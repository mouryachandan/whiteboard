import { AISummaryResultSchema, type AISummaryResult } from '@mirro/shared';
import { callLLMForJson } from './llm.js';

export interface SummaryInput {
  focus?: string;
  totalObjects?: number;
  objects: Array<{
    id: string;
    type: string;
    text?: string;
    title?: string;
    theme?: string;
  }>;
  comments?: string[];
}

export async function processSummaryJob(input: SummaryInput): Promise<AISummaryResult> {
  const stats = {
    totalObjects: input.totalObjects ?? input.objects.length,
    stickyNotes: input.objects.filter((o) => o.type === 'sticky').length,
    shapes: input.objects.filter((o) => o.type === 'rectangle' || o.type === 'ellipse' || o.type === 'text').length,
    connectors: input.objects.filter((o) => o.type === 'connector').length,
    frames: input.objects.filter((o) => o.type === 'frame').length,
  };

  try {
    const llmRes = await callLLMForJson(
      `You are Mirro's AI facilitator. Analyze the whiteboard contents and produce a concise executive summary and concrete action items.
Return ONLY valid JSON matching:
{
  "headline": "One sentence executive takeaway",
  "discussionPoints": ["Main point 1", "Main point 2"],
  "keyDecisions": ["Decision 1"],
  "openQuestions": ["Question 1"],
  "actionItems": [{ "title": "Concrete next step", "owner": "Suggested role or person", "priority": "high" | "medium" | "low", "category": "Product|Engineering|Design|Ops" }],
  "themes": [{ "name": "Theme", "count": 3 }]
}`,
      JSON.stringify({
        focus: input.focus,
        objects: input.objects.slice(0, 250).map((o) => ({
          type: o.type,
          text: o.title ? `${o.title}: ${o.text ?? ''}` : o.text,
          theme: o.theme,
        })),
        comments: (input.comments ?? []).slice(0, 50),
      }),
    );

    if (llmRes) {
      const candidate = {
        ...(llmRes.data as Record<string, unknown>),
        stats,
        provider: llmRes.provider,
        model: llmRes.model,
      };
      const parsed = AISummaryResultSchema.safeParse(candidate);
      if (parsed.success) return parsed.data;
      console.warn('[ai:summary] LLM output failed validation, falling back:', parsed.error.message);
    }
  } catch (err) {
    console.warn('[ai:summary] LLM call failed, falling back to heuristic engine:', err);
  }

  return summarizeWithHeuristics(input, stats);
}

export function summarizeWithHeuristics(
  input: SummaryInput,
  stats: NonNullable<AISummaryResult['stats']>,
): AISummaryResult {
  const texts = input.objects
    .map((o) => (o.type === 'frame' ? o.title : o.text) ?? '')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  const stickies = input.objects
    .filter((o) => o.type === 'sticky' && o.text?.trim())
    .map((o) => o.text!.trim());

  const frames = input.objects
    .filter((o) => o.type === 'frame' && (o.title?.trim() || o.text?.trim()))
    .map((o) => (o.title ?? o.text ?? '').trim());

  const comments = input.comments ?? [];

  // Count themes from clustered stickies or frames
  const themeCounts = new Map<string, number>();
  for (const obj of input.objects) {
    if (obj.theme?.trim()) {
      themeCounts.set(obj.theme.trim(), (themeCounts.get(obj.theme.trim()) ?? 0) + 1);
    }
  }
  if (themeCounts.size === 0) {
    for (const f of frames) {
      themeCounts.set(f, 1);
    }
  }
  const themes = Array.from(themeCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const discussionPoints = Array.from(
    new Set([...(stickies.length > 0 ? stickies : texts).slice(0, 6), ...comments.slice(0, 2)]),
  ).slice(0, 7);

  const decisionRegex = /\b(decide|agreed|approved|ship|launch|will use|chosen|confirmed|go with)\b/i;
  const questionRegex = /(\?|\b(how|why|should we|what if|whether|open question|tbd|risk)\b)/i;
  const actionRegex = /\b(add|build|create|fix|improve|reduce|send|schedule|optimize|export|review|implement|test|design|update|migrate)\b/i;

  const allSentences = [...texts, ...comments];
  const keyDecisions = allSentences.filter((s) => decisionRegex.test(s)).slice(0, 5);
  if (keyDecisions.length === 0 && frames.length > 0) {
    keyDecisions.push(`Organized canvas into ${frames.length} structured section(s): ${frames.slice(0, 3).join(', ')}.`);
  }

  const openQuestions = allSentences.filter((s) => questionRegex.test(s)).slice(0, 5);
  if (openQuestions.length === 0 && stats.stickyNotes > 0) {
    openQuestions.push('Which top 2 items should be prioritized for the next milestone?');
    openQuestions.push('Who will own validation and success metrics for each theme?');
  }

  const actionCandidates = allSentences.filter((s) => actionRegex.test(s)).slice(0, 6);
  const actionItems = (actionCandidates.length > 0 ? actionCandidates : discussionPoints.slice(0, 3)).map(
    (title, idx) => ({
      title: title.slice(0, 220),
      owner: inferOwner(title),
      priority: idx < 2 ? ('high' as const) : idx < 4 ? ('medium' as const) : ('low' as const),
      category: inferCategory(title),
    }),
  );

  const headline =
    stats.totalObjects === 0
      ? 'This board is currently empty — add sticky notes or diagrams to generate insights.'
      : `Synthesized ${stats.totalObjects} canvas object(s) (${stats.stickyNotes} stickies, ${stats.shapes} shapes, ${stats.frames} frames) into ${actionItems.length} action item(s).`;

  return AISummaryResultSchema.parse({
    headline,
    discussionPoints:
      discussionPoints.length > 0 ? discussionPoints : ['No text elements found on the board yet.'],
    keyDecisions,
    openQuestions,
    actionItems,
    themes,
    stats,
    provider: 'heuristic',
    model: 'mirro-summary-v1',
  });
}

function inferOwner(text: string): string {
  const lower = text.toLowerCase();
  if (/(design|ux|ui|mobile|gesture|layout|qa)/.test(lower)) return 'Design';
  if (/(render|fps|redis|postgres|api|scale|perf|optimize|cache|crdt|backend)/.test(lower))
    return 'Engineering';
  if (/(onboard|template|launch|growth|roadmap|metric|milestone)/.test(lower)) return 'Product';
  if (/(slack|email|review|schedule|meeting|retro)/.test(lower)) return 'Team Lead';
  return 'Unassigned';
}

function inferCategory(text: string): string {
  const lower = text.toLowerCase();
  if (/(design|ux|ui|mobile|gesture|layout)/.test(lower)) return 'Design';
  if (/(render|fps|redis|postgres|api|scale|perf|optimize|cache|crdt)/.test(lower))
    return 'Engineering';
  if (/(ai|cluster|summary|diagram|llm)/.test(lower)) return 'AI';
  return 'Product';
}
