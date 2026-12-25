import { AIDiagramResultSchema, type AIDiagramResult, type AIDiagramNode, type AIDiagramEdge } from '@mirro/shared';
import { callLLMForJson } from './llm.js';

export async function processDiagramJob(prompt: string): Promise<AIDiagramResult> {
  // Try LLM first when configured
  try {
    const llmRes = await callLLMForJson(
      `You are Mirro's system architect AI. Convert the user's natural language request into a clean, logically laid-out architecture diagram.
Return ONLY valid JSON matching:
{
  "title": "Diagram Title",
  "description": "Short summary",
  "nodes": [
    {
      "key": "unique_snake_case_key",
      "type": "rectangle" | "ellipse" | "sticky" | "text",
      "label": "Short Component Name",
      "subtitle": "Role / tech stack",
      "x": 0,
      "y": 0,
      "width": 190,
      "height": 78,
      "fill": "#EFF6FF",
      "stroke": "#2563EB",
      "textColor": "#0F172A",
      "layer": 0
    }
  ],
  "edges": [
    { "from": "node_key_a", "to": "node_key_b", "label": "Protocol / action", "style": "curved", "dashed": false }
  ]
}
Arrange nodes cleanly left-to-right across layers (x spacing ~260px, y spacing ~130px) with no overlap. Use 5 to 11 nodes.`,
      prompt,
    );

    if (llmRes) {
      const candidate = {
        ...(llmRes.data as Record<string, unknown>),
        provider: llmRes.provider,
        model: llmRes.model,
      };
      const parsed = AIDiagramResultSchema.safeParse(candidate);
      if (parsed.success) {
        return parsed.data;
      }
      console.warn('[ai:diagram] LLM output failed validation, falling back:', parsed.error.message);
    }
  } catch (err) {
    console.warn('[ai:diagram] LLM call failed, falling back to blueprint engine:', err);
  }

  return generateDiagramHeuristic(prompt);
}

interface BlueprintNode {
  key: string;
  label: string;
  subtitle: string;
  layer: number;
  kind?: 'client' | 'gateway' | 'service' | 'cache' | 'db' | 'queue' | 'worker' | 'external';
}

const KIND_STYLE: Record<NonNullable<BlueprintNode['kind']>, { fill: string; stroke: string; type: AIDiagramNode['type'] }> = {
  client: { fill: '#EFF6FF', stroke: '#2563EB', type: 'rectangle' },
  gateway: { fill: '#EEF2FF', stroke: '#4F46E5', type: 'rectangle' },
  service: { fill: '#F5F3FF', stroke: '#7C3AED', type: 'rectangle' },
  cache: { fill: '#FFF7ED', stroke: '#EA580C', type: 'ellipse' },
  db: { fill: '#ECFDF5', stroke: '#059669', type: 'rectangle' },
  queue: { fill: '#FEF3C7', stroke: '#D97706', type: 'rectangle' },
  worker: { fill: '#FDF2F8', stroke: '#DB2777', type: 'rectangle' },
  external: { fill: '#F1F5F9', stroke: '#475569', type: 'rectangle' },
};

function layoutBlueprint(
  title: string,
  description: string,
  nodes: BlueprintNode[],
  edges: Array<Omit<AIDiagramEdge, 'dashed'> & { dashed?: boolean }>,
): AIDiagramResult {
  const byLayer = new Map<number, BlueprintNode[]>();
  for (const n of nodes) {
    const arr = byLayer.get(n.layer) ?? [];
    arr.push(n);
    byLayer.set(n.layer, arr);
  }
  const maxRows = Math.max(...Array.from(byLayer.values()).map((a) => a.length));
  const NODE_W = 195;
  const NODE_H = 78;
  const COL_GAP = 75;
  const ROW_GAP = 54;
  const totalH = maxRows * NODE_H + (maxRows - 1) * ROW_GAP;

  const positioned: AIDiagramNode[] = [];
  for (const [layer, list] of Array.from(byLayer.entries()).sort((a, b) => a[0] - b[0])) {
    const colH = list.length * NODE_H + (list.length - 1) * ROW_GAP;
    const startY = Math.round((totalH - colH) / 2);
    list.forEach((n, idx) => {
      const style = KIND_STYLE[n.kind ?? 'service'];
      positioned.push({
        key: n.key,
        type: style.type,
        label: n.label,
        subtitle: n.subtitle,
        x: layer * (NODE_W + COL_GAP),
        y: startY + idx * (NODE_H + ROW_GAP),
        width: NODE_W,
        height: NODE_H,
        fill: style.fill,
        stroke: style.stroke,
        textColor: '#0F172A',
        layer,
      });
    });
  }

  return AIDiagramResultSchema.parse({
    title,
    description,
    nodes: positioned,
    edges,
    provider: 'heuristic',
    model: 'mirro-architect-v1',
  });
}

export function generateDiagramHeuristic(prompt: string): AIDiagramResult {
  const p = prompt.toLowerCase();

  if (p.includes('url short') || p.includes('shortener') || p.includes('bitly')) {
    return layoutBlueprint(
      'URL Shortener Architecture',
      'High-read redirect flow with cache layer, base62 key generator, and analytics pipeline',
      [
        { key: 'client', label: 'Web / Mobile Client', subtitle: 'Browser or API consumer', layer: 0, kind: 'client' },
        { key: 'cdn', label: 'CDN / Load Balancer', subtitle: 'TLS & rate limiting', layer: 1, kind: 'gateway' },
        { key: 'write_svc', label: 'Shorten Service', subtitle: 'POST /urls (Base62)', layer: 2, kind: 'service' },
        { key: 'read_svc', label: 'Redirect Service', subtitle: 'GET /:code (301/302)', layer: 2, kind: 'service' },
        { key: 'keygen', label: 'Key Generation Svc', subtitle: 'Pre-allocated ranges', layer: 3, kind: 'worker' },
        { key: 'redis', label: 'Redis Cache', subtitle: 'Hot URLs (LRU)', layer: 3, kind: 'cache' },
        { key: 'db', label: 'URL Mapping DB', subtitle: 'PostgreSQL / Sharded', layer: 4, kind: 'db' },
        { key: 'analytics', label: 'Click Analytics Queue', subtitle: 'Async Kafka / BullMQ', layer: 4, kind: 'queue' },
      ],
      [
        { from: 'client', to: 'cdn', label: 'HTTPS', style: 'straight' },
        { from: 'cdn', to: 'write_svc', label: 'POST', style: 'curved' },
        { from: 'cdn', to: 'read_svc', label: 'GET', style: 'curved' },
        { from: 'write_svc', to: 'keygen', label: 'Reserve ID', style: 'straight' },
        { from: 'write_svc', to: 'db', label: 'Persist', style: 'curved' },
        { from: 'read_svc', to: 'redis', label: 'Cache lookup', style: 'straight' },
        { from: 'redis', to: 'db', label: 'Cache miss', style: 'straight', dashed: true },
        { from: 'read_svc', to: 'analytics', label: 'Click event', style: 'curved', dashed: true },
      ],
    );
  }

  if (p.includes('chat') || p.includes('messag') || p.includes('slack') || p.includes('whatsapp')) {
    return layoutBlueprint(
      'Real-Time Chat Architecture',
      'WebSocket gateway with Redis pub/sub fan-out, durable message storage, and push alerts',
      [
        { key: 'client', label: 'Chat Clients', subtitle: 'Web, iOS, Android', layer: 0, kind: 'client' },
        { key: 'ws', label: 'WebSocket Gateway', subtitle: 'Stateful connections', layer: 1, kind: 'gateway' },
        { key: 'msg_svc', label: 'Messaging Service', subtitle: 'Routing & ordering', layer: 2, kind: 'service' },
        { key: 'presence', label: 'Presence Service', subtitle: 'Online / typing state', layer: 2, kind: 'service' },
        { key: 'pubsub', label: 'Redis Pub/Sub', subtitle: 'Multi-node fan-out', layer: 3, kind: 'cache' },
        { key: 'db', label: 'Messages DB', subtitle: 'Time-ordered store', layer: 3, kind: 'db' },
        { key: 'push', label: 'Push Worker', subtitle: 'APNs / FCM / Email', layer: 4, kind: 'worker' },
      ],
      [
        { from: 'client', to: 'ws', label: 'WSS', style: 'straight' },
        { from: 'ws', to: 'msg_svc', label: 'Send msg', style: 'curved' },
        { from: 'ws', to: 'presence', label: 'Heartbeat', style: 'curved' },
        { from: 'msg_svc', to: 'pubsub', label: 'Broadcast', style: 'straight' },
        { from: 'msg_svc', to: 'db', label: 'Store', style: 'curved' },
        { from: 'pubsub', to: 'push', label: 'Offline users', style: 'straight', dashed: true },
      ],
    );
  }

  if (p.includes('e-commerce') || p.includes('ecommerce') || p.includes('shop') || p.includes('checkout') || p.includes('payment')) {
    return layoutBlueprint(
      'E-Commerce Checkout Architecture',
      'Event-driven storefront with inventory reservation, payment gateway, and fulfillment workers',
      [
        { key: 'web', label: 'Storefront UI', subtitle: 'React / Next.js', layer: 0, kind: 'client' },
        { key: 'gw', label: 'API Gateway', subtitle: 'Auth & throttling', layer: 1, kind: 'gateway' },
        { key: 'catalog', label: 'Catalog & Cart', subtitle: 'Search & sessions', layer: 2, kind: 'service' },
        { key: 'orders', label: 'Order Service', subtitle: 'Saga orchestrator', layer: 2, kind: 'service' },
        { key: 'stripe', label: 'Payment Provider', subtitle: 'Stripe / Webhooks', layer: 3, kind: 'external' },
        { key: 'db', label: 'Orders & Inventory DB', subtitle: 'PostgreSQL ACID', layer: 3, kind: 'db' },
        { key: 'queue', label: 'Fulfillment Queue', subtitle: 'Shipping & receipts', layer: 4, kind: 'queue' },
      ],
      [
        { from: 'web', to: 'gw', label: 'REST', style: 'straight' },
        { from: 'gw', to: 'catalog', label: 'Browse', style: 'curved' },
        { from: 'gw', to: 'orders', label: 'Checkout', style: 'curved' },
        { from: 'orders', to: 'stripe', label: 'Charge', style: 'straight' },
        { from: 'orders', to: 'db', label: 'Reserve stock', style: 'curved' },
        { from: 'orders', to: 'queue', label: 'OrderPlaced', style: 'curved', dashed: true },
      ],
    );
  }

  if (p.includes('rag') || p.includes('ai') || p.includes('llm') || p.includes('agent')) {
    return layoutBlueprint(
      'RAG & AI Pipeline Architecture',
      'Document ingestion, vector retrieval, prompt orchestration, and streaming LLM responses',
      [
        { key: 'user', label: 'User App', subtitle: 'Chat & streaming UI', layer: 0, kind: 'client' },
        { key: 'api', label: 'Orchestrator API', subtitle: 'Guardrails & auth', layer: 1, kind: 'gateway' },
        { key: 'ingest', label: 'Ingestion Worker', subtitle: 'Chunk + embed docs', layer: 2, kind: 'worker' },
        { key: 'retriever', label: 'Retriever Service', subtitle: 'Hybrid search + rerank', layer: 2, kind: 'service' },
        { key: 'vectordb', label: 'Vector Database', subtitle: 'pgvector / Embeddings', layer: 3, kind: 'db' },
        { key: 'llm', label: 'LLM Gateway', subtitle: 'OpenAI / Gemini', layer: 3, kind: 'external' },
      ],
      [
        { from: 'user', to: 'api', label: 'Prompt / SSE', style: 'straight' },
        { from: 'api', to: 'retriever', label: 'Query', style: 'curved' },
        { from: 'ingest', to: 'vectordb', label: 'Upsert vectors', style: 'straight' },
        { from: 'retriever', to: 'vectordb', label: 'Top-K similarity', style: 'curved' },
        { from: 'api', to: 'llm', label: 'Grounded context', style: 'curved' },
      ],
    );
  }

  // Generic architecture tailored to the prompt title
  const cleanTitle = prompt
    .replace(/^(draw|create|design|build|show)\s+(the\s+|a\s+|an\s+)?/i, '')
    .trim()
    .slice(0, 60);
  const title = cleanTitle
    ? `${cleanTitle.charAt(0).toUpperCase()}${cleanTitle.slice(1)}`
    : 'System Architecture';

  return layoutBlueprint(
    title,
    `Generated architecture blueprint for: "${prompt.slice(0, 120)}"`,
    [
      { key: 'client', label: 'Client Application', subtitle: 'Web & Mobile UI', layer: 0, kind: 'client' },
      { key: 'gateway', label: 'API Gateway', subtitle: 'Auth, TLS, Rate Limit', layer: 1, kind: 'gateway' },
      { key: 'core', label: 'Core App Service', subtitle: 'Business logic', layer: 2, kind: 'service' },
      { key: 'cache', label: 'Redis Cache', subtitle: 'Hot data & sessions', layer: 3, kind: 'cache' },
      { key: 'db', label: 'Primary Database', subtitle: 'PostgreSQL', layer: 3, kind: 'db' },
      { key: 'queue', label: 'Async Job Queue', subtitle: 'Background events', layer: 3, kind: 'queue' },
      { key: 'worker', label: 'Background Worker', subtitle: 'Notifications & AI', layer: 4, kind: 'worker' },
    ],
    [
      { from: 'client', to: 'gateway', label: 'HTTPS / WSS', style: 'straight' },
      { from: 'gateway', to: 'core', label: 'Route', style: 'straight' },
      { from: 'core', to: 'cache', label: 'Read-through', style: 'curved' },
      { from: 'core', to: 'db', label: 'Read / Write', style: 'curved' },
      { from: 'core', to: 'queue', label: 'Enqueue job', style: 'curved', dashed: true },
      { from: 'queue', to: 'worker', label: 'Process', style: 'straight' },
    ],
  );
}
