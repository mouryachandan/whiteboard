import type * as Y from 'yjs';
import type {
  AIClusterResult,
  AIDiagramResult,
  BoardObject,
  ConnectorObject,
  FrameObject,
} from './schemas.js';
import { STICKY_COLORS } from './constants.js';

function createSiblingYMap(map: Y.Map<Y.Map<unknown>>): Y.Map<unknown> {
  const YMapCtor = map.constructor as new () => Y.Map<unknown>;
  return new YMapCtor();
}

export function getObjectsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>('objects');
}

export function getZOrderArray(doc: Y.Doc): Y.Array<string> {
  return doc.getArray<string>('zOrder');
}

function makeObjId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function readObjectById(doc: Y.Doc, objectId: string): BoardObject | null {
  const yObj = getObjectsMap(doc).get(objectId);
  if (!yObj) return null;
  return yObj.toJSON() as BoardObject;
}

export function readAllObjects(doc: Y.Doc): BoardObject[] {
  const map = getObjectsMap(doc);
  const zOrder = getZOrderArray(doc).toArray();
  const seen = new Set<string>();
  const out: BoardObject[] = [];

  for (const id of zOrder) {
    if (seen.has(id)) continue;
    const yObj = map.get(id);
    if (!yObj) continue;
    seen.add(id);
    out.push(yObj.toJSON() as BoardObject);
  }
  map.forEach((yObj, id) => {
    if (seen.has(id)) return;
    out.push(yObj.toJSON() as BoardObject);
  });
  return out;
}

export function upsertObject(doc: Y.Doc, obj: BoardObject, origin?: unknown): void {
  doc.transact(() => {
    const map = getObjectsMap(doc);
    const zOrder = getZOrderArray(doc);
    const existing = map.get(obj.id);
    if (existing) {
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) existing.set(k, v);
      }
    } else {
      const yObj = createSiblingYMap(map);
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) yObj.set(k, v);
      }
      map.set(obj.id, yObj);
      zOrder.push([obj.id]);
    }
  }, origin);
}

export function patchObject(
  doc: Y.Doc,
  objectId: string,
  changes: Partial<BoardObject> & Record<string, unknown>,
  origin?: unknown,
): BoardObject | null {
  const map = getObjectsMap(doc);
  const yObj = map.get(objectId);
  if (!yObj) return null;
  doc.transact(() => {
    for (const [k, v] of Object.entries(changes)) {
      if (v === undefined) continue;
      yObj.set(k, v);
    }
  }, origin);
  return yObj.toJSON() as BoardObject;
}

export function deleteObjects(doc: Y.Doc, objectIds: string[], origin?: unknown): number {
  const targets = new Set(objectIds);
  let removed = 0;
  doc.transact(() => {
    const map = getObjectsMap(doc);
    const zOrder = getZOrderArray(doc);
    for (const id of targets) {
      if (map.has(id)) {
        map.delete(id);
        removed++;
      }
    }
    const kept = zOrder.toArray().filter((id) => !targets.has(id));
    if (zOrder.length > 0) zOrder.delete(0, zOrder.length);
    if (kept.length > 0) zOrder.push(kept);
  }, origin);
  return removed;
}

export function reorderObjects(
  doc: Y.Doc,
  objectIds: string[],
  position: 'front' | 'back',
  origin?: unknown,
): void {
  const targets = new Set(objectIds);
  doc.transact(() => {
    const zOrder = getZOrderArray(doc);
    const current = zOrder.toArray();
    const rest = current.filter((id) => !targets.has(id));
    const moved = current.filter((id) => targets.has(id));
    const next = position === 'front' ? [...rest, ...moved] : [...moved, ...rest];
    if (zOrder.length > 0) zOrder.delete(0, zOrder.length);
    if (next.length > 0) zOrder.push(next);
  }, origin);
}

export function applyClusterResultToDoc(
  doc: Y.Doc,
  result: AIClusterResult,
  actorId: string,
  options?: { anchorX?: number; anchorY?: number },
): { createdFrameIds: string[]; updatedNoteIds: string[] } {
  const anchorX = options?.anchorX ?? 120;
  const anchorY = options?.anchorY ?? 120;
  const createdFrameIds: string[] = [];
  const updatedNoteIds: string[] = [];
  const now = Date.now();
  const NOTE_W = 210;
  const NOTE_H = 155;
  const GAP = 20;
  const PAD = 28;
  const COLS = 2;

  let cursorX = anchorX;

  doc.transact(() => {
    const map = getObjectsMap(doc);
    const zOrder = getZOrderArray(doc);

    result.clusters.forEach((cluster, clusterIdx) => {
      const validIds = cluster.noteIds.filter((id) => map.has(id));
      if (validIds.length === 0) return;

      const cols = Math.min(COLS, validIds.length);
      const rows = Math.ceil(validIds.length / cols);
      const frameW = cols * NOTE_W + (cols - 1) * GAP + PAD * 2;
      const frameH = rows * NOTE_H + (rows - 1) * GAP + PAD * 2 + 28;
      const frameId = makeObjId(`cluster_${clusterIdx}`);

      const frame: FrameObject = {
        id: frameId,
        type: 'frame',
        title: cluster.theme,
        text: cluster.summary ?? '',
        x: Math.round(cursorX),
        y: Math.round(anchorY),
        width: Math.round(frameW),
        height: Math.round(frameH),
        fill: cluster.color || '#EEF2FF',
        stroke: '#6366F1',
        strokeWidth: 1.5,
        isCluster: true,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: now,
        updatedAt: now,
      };

      const yFrame = createSiblingYMap(map);
      for (const [k, v] of Object.entries(frame)) {
        if (v !== undefined) yFrame.set(k, v);
      }
      map.set(frameId, yFrame);
      zOrder.unshift([frameId]);
      createdFrameIds.push(frameId);

      validIds.forEach((noteId, idx) => {
        const yNote = map.get(noteId);
        if (!yNote) return;
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        yNote.set('x', Math.round(cursorX + PAD + col * (NOTE_W + GAP)));
        yNote.set('y', Math.round(anchorY + PAD + 28 + row * (NOTE_H + GAP)));
        yNote.set('width', NOTE_W);
        yNote.set('height', NOTE_H);
        yNote.set('theme', cluster.theme);
        yNote.set('updatedBy', actorId);
        yNote.set('updatedAt', now);
        updatedNoteIds.push(noteId);
      });

      cursorX += frameW + 48;
    });
  }, { userId: actorId, source: 'ai-cluster' });

  return { createdFrameIds, updatedNoteIds };
}

export function applyDiagramResultToDoc(
  doc: Y.Doc,
  result: AIDiagramResult,
  actorId: string,
  options?: { originX?: number; originY?: number },
): { createdIds: string[] } {
  const originX = options?.originX ?? 120;
  const originY = options?.originY ?? 120;
  const createdIds: string[] = [];
  const keyToId = new Map<string, string>();
  const now = Date.now();

  doc.transact(() => {
    const map = getObjectsMap(doc);
    const zOrder = getZOrderArray(doc);

    const write = (obj: BoardObject) => {
      const yObj = createSiblingYMap(map);
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) yObj.set(k, v);
      }
      map.set(obj.id, yObj);
      zOrder.push([obj.id]);
      createdIds.push(obj.id);
    };

    for (const node of result.nodes) {
      const id = makeObjId('node');
      keyToId.set(node.key, id);
      const labelText = node.subtitle ? `${node.label}\n${node.subtitle}` : node.label;
      const base = {
        id,
        x: Math.round(originX + node.x),
        y: Math.round(originY + node.y),
        width: Math.round(node.width),
        height: Math.round(node.height),
        fill: node.fill,
        stroke: node.stroke,
        strokeWidth: 1.6,
        text: labelText,
        textColor: node.textColor ?? '#0F172A',
        fontSize: 12,
        fontWeight: 'medium' as const,
        textAlign: 'center' as const,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: now,
        updatedAt: now,
      };
      if (node.type === 'ellipse') {
        write({ ...base, type: 'ellipse' });
      } else if (node.type === 'sticky') {
        write({ ...base, type: 'sticky' });
      } else if (node.type === 'text') {
        write({ ...base, type: 'text' });
      } else {
        write({ ...base, type: 'rectangle', borderRadius: 10 });
      }
    }

    for (const edge of result.edges) {
      const startObjectId = keyToId.get(edge.from) ?? null;
      const endObjectId = keyToId.get(edge.to) ?? null;
      const startNode = result.nodes.find((n) => n.key === edge.from);
      const endNode = result.nodes.find((n) => n.key === edge.to);
      if (!startNode || !endNode) continue;

      const startX = Math.round(originX + startNode.x + startNode.width / 2);
      const startY = Math.round(originY + startNode.y + startNode.height / 2);
      const endX = Math.round(originX + endNode.x + endNode.width / 2);
      const endY = Math.round(originY + endNode.y + endNode.height / 2);

      const conn: ConnectorObject = {
        id: makeObjId('edge'),
        type: 'connector',
        x: Math.min(startX, endX),
        y: Math.min(startY, endY),
        width: Math.max(Math.abs(endX - startX), 1),
        height: Math.max(Math.abs(endY - startY), 1),
        startObjectId,
        endObjectId,
        startX,
        startY,
        endX,
        endY,
        startArrow: 'none',
        endArrow: 'arrow',
        connectorStyle: edge.style ?? 'curved',
        dashed: edge.dashed ?? false,
        fill: 'transparent',
        stroke: '#475569',
        strokeWidth: 1.6,
        text: edge.label ?? '',
        textColor: '#334155',
        fontSize: 11,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: now,
        updatedAt: now,
      };
      write(conn);
    }
  }, { userId: actorId, source: 'ai-diagram' });

  return { createdIds };
}

export function seedTemplateIntoDoc(
  doc: Y.Doc,
  template: 'blank' | 'brainstorm' | 'architecture' | 'retro',
  userId: string,
  userName: string,
): void {
  if (template === 'blank') return;
  const now = Date.now();

  if (template === 'brainstorm') {
    const notes = [
      'Improve onboarding tutorial for first-time users',
      'Add keyboard shortcuts palette',
      'Optimize canvas rendering for 2,000+ objects',
      'Auto-cluster sticky notes with AI',
      'Add Slack & email @mention notifications',
      'Export board summary as Markdown',
    ];
    notes.forEach((text, i) => {
      upsertObject(doc, {
        id: makeObjId(`seed_${i}`),
        type: 'sticky',
        x: 120 + (i % 3) * 240,
        y: 120 + Math.floor(i / 3) * 195,
        width: 210,
        height: 165,
        fill: STICKY_COLORS[i % STICKY_COLORS.length],
        stroke: 'rgba(15,23,42,0.08)',
        strokeWidth: 1,
        text,
        textColor: '#1E293B',
        fontSize: 14,
        authorName: userName,
        createdBy: userId,
        updatedBy: userId,
        createdAt: now,
        updatedAt: now,
      });
    });
    return;
  }

  if (template === 'retro') {
    const cols = [
      { title: 'Went Well', color: '#ECFDF5', stroke: '#10B981', note: 'Smooth release & zero downtime' },
      { title: 'To Improve', color: '#FFFBEB', stroke: '#F59E0B', note: 'Need clearer PR review ownership' },
      { title: 'Action Items', color: '#EEF2FF', stroke: '#6366F1', note: 'Automate regression test checks' },
    ];
    cols.forEach((col, i) => {
      const fx = 100 + i * 320;
      upsertObject(doc, {
        id: makeObjId(`frame_${i}`),
        type: 'frame',
        title: col.title,
        text: '',
        x: fx,
        y: 100,
        width: 280,
        height: 360,
        fill: col.color,
        stroke: col.stroke,
        strokeWidth: 1.5,
        createdBy: userId,
        updatedBy: userId,
        createdAt: now,
        updatedAt: now,
      });
      upsertObject(doc, {
        id: makeObjId(`retro_${i}`),
        type: 'sticky',
        x: fx + 35,
        y: 140,
        width: 210,
        height: 155,
        fill: STICKY_COLORS[i % STICKY_COLORS.length],
        stroke: 'rgba(15,23,42,0.08)',
        strokeWidth: 1,
        text: col.note,
        textColor: '#1E293B',
        fontSize: 14,
        authorName: userName,
        createdBy: userId,
        updatedBy: userId,
        createdAt: now,
        updatedAt: now,
      });
    });
    return;
  }

  if (template === 'architecture') {
    applyDiagramResultToDoc(
      doc,
      {
        title: 'Starter Architecture',
        description: 'Client, API Server, and PostgreSQL',
        nodes: [
          { key: 'web', type: 'rectangle', label: 'Web App', subtitle: 'React + Yjs', x: 0, y: 80, width: 190, height: 78, fill: '#EFF6FF', stroke: '#2563EB', textColor: '#0F172A' },
          { key: 'api', type: 'rectangle', label: 'API & WS Server', subtitle: 'Express + ws', x: 270, y: 80, width: 190, height: 78, fill: '#EEF2FF', stroke: '#4F46E5', textColor: '#0F172A' },
          { key: 'db', type: 'rectangle', label: 'Neon PostgreSQL', subtitle: 'Cloud Database', x: 540, y: 80, width: 190, height: 78, fill: '#ECFDF5', stroke: '#059669', textColor: '#0F172A' },
        ],
        edges: [
          { from: 'web', to: 'api', label: 'HTTPS / WSS', style: 'straight', dashed: false },
          { from: 'api', to: 'db', label: 'SSL SQL', style: 'straight', dashed: false },
        ],
        provider: 'heuristic',
        model: 'starter',
      },
      userId,
      { originX: 120, originY: 120 },
    );
  }
}

