import {
  AIClusterResultSchema,
  AIDiagramResultSchema,
  AISummaryResultSchema,
  type AIJobType,
} from '@mirro/shared';
import { query } from '../db/pool.js';
import type { YjsRoomManager } from './yjsRoomManager.js';
import { createNotification } from './notifications.js';
import { processClusterJob, type ClusterNoteInput } from '../ai/cluster.js';
import { processDiagramJob } from '../ai/diagram.js';
import { processSummaryJob, type SummaryInput } from '../ai/summary.js';

export interface AIJobPayload {
  jobId: string;
  boardId: string;
  type: AIJobType;
  requestedBy: string;
  input: Record<string, unknown>;
}

/**
 * In-process AI job runner (replaces BullMQ + Redis worker).
 * Jobs run asynchronously in the same Node.js process and mutate the live Yjs room directly.
 */
export class AIQueueService {
  private readonly roomManager: YjsRoomManager;
  private readonly activeJobs = new Set<Promise<void>>();

  constructor(roomManager: YjsRoomManager) {
    this.roomManager = roomManager;
  }

  async enqueueJob(payload: AIJobPayload): Promise<void> {
    setImmediate(() => {
      const task = this.runJob(payload).finally(() => {
        this.activeJobs.delete(task);
      });
      this.activeJobs.add(task);
    });
  }

  private async runJob(payload: AIJobPayload): Promise<void> {
    const { jobId, boardId, type, requestedBy, input } = payload;
    console.log(`[ai-runner] Processing job ${jobId} (${type}) for board ${boardId}`);

    try {
      await query(
        `UPDATE ai_jobs SET status = 'processing', updated_at = NOW() WHERE id = $1`,
        [jobId],
      );

      if (type === 'cluster') {
        const notes = (input.notes as ClusterNoteInput[]) ?? [];
        const rawResult = await processClusterJob(notes);
        const validated = AIClusterResultSchema.parse(rawResult);
        await this.roomManager.applyClusterViaYjs(boardId, validated, requestedBy, {
          anchorX: typeof input.anchorX === 'number' ? input.anchorX : undefined,
          anchorY: typeof input.anchorY === 'number' ? input.anchorY : undefined,
        });
        await query(
          `UPDATE ai_jobs SET status = 'completed', result = $2::jsonb, applied_to_board = $3, updated_at = NOW(), completed_at = NOW() WHERE id = $1`,
          [jobId, JSON.stringify(validated), true],
        );
        await createNotification({
          userId: requestedBy,
          type: 'ai_complete',
          title: 'AI Clustering complete',
          body: `Grouped notes into ${validated.clusters.length} labeled theme(s) on your board.`,
          boardId,
        });
      } else if (type === 'diagram') {
        const prompt = String(input.prompt ?? '');
        const rawResult = await processDiagramJob(prompt);
        const validated = AIDiagramResultSchema.parse(rawResult);
        await this.roomManager.applyDiagramViaYjs(boardId, validated, requestedBy, {
          originX: typeof input.originX === 'number' ? input.originX : 120,
          originY: typeof input.originY === 'number' ? input.originY : 120,
        });
        await query(
          `UPDATE ai_jobs SET status = 'completed', result = $2::jsonb, applied_to_board = $3, updated_at = NOW(), completed_at = NOW() WHERE id = $1`,
          [jobId, JSON.stringify(validated), true],
        );
        await createNotification({
          userId: requestedBy,
          type: 'ai_complete',
          title: `AI Diagram ready: ${validated.title}`,
          body: `Added ${validated.nodes.length} components and ${validated.edges.length} connectors to the canvas.`,
          boardId,
        });
      } else if (type === 'summary') {
        const rawResult = await processSummaryJob(input as unknown as SummaryInput);
        const validated = AISummaryResultSchema.parse(rawResult);
        await query(
          `UPDATE ai_jobs SET status = 'completed', result = $2::jsonb, applied_to_board = $3, updated_at = NOW(), completed_at = NOW() WHERE id = $1`,
          [jobId, JSON.stringify(validated), false],
        );
        await createNotification({
          userId: requestedBy,
          type: 'ai_complete',
          title: 'Board Summary & Action Items ready',
          body: `Identified ${validated.discussionPoints.length} key points and ${validated.actionItems.length} action items.`,
          boardId,
        });
      } else {
        throw new Error(`Unsupported AI job type: ${String(type)}`);
      }

      console.log(`[ai-runner] Completed job ${jobId} (${type})`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI job failed';
      console.error(`[ai-runner] Failed job ${jobId}:`, message);
      await query(
        `UPDATE ai_jobs SET status = 'failed', error = $2, updated_at = NOW(), completed_at = NOW() WHERE id = $1`,
        [jobId, message],
      ).catch(() => {});
    }
  }

  async close(): Promise<void> {
    if (this.activeJobs.size > 0) {
      await Promise.allSettled(Array.from(this.activeJobs));
    }
  }
}
