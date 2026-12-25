import { AIClusterResultSchema, type AIClusterResult } from '@mirro/shared';
import { callLLMForJson } from './llm.js';

export interface ClusterNoteInput {
  id: string;
  text: string;
  x?: number;
  y?: number;
}

const CLUSTER_COLORS = [
  '#EEF2FF', // Indigo tint
  '#ECFDF5', // Emerald tint
  '#FFFBEB', // Amber tint
  '#EFF6FF', // Blue tint
  '#FDF2F8', // Pink tint
  '#F5F3FF', // Violet tint
  '#FFF7ED', // Orange tint
];

const THEME_LEXICONS: Array<{ label: string; keywords: string[]; summary: string }> = [
  {
    label: 'Onboarding & Growth',
    keywords: ['onboard', 'template', 'signup', 'trial', 'activation', 'welcome', 'tutorial', 'growth', 'funnel', 'invite', 'first'],
    summary: 'Ideas to help new users get value faster and drive adoption.',
  },
  {
    label: 'Performance & Scale',
    keywords: ['fast', 'fps', 'render', 'latency', 'scale', 'optimize', 'cache', 'redis', 'load', 'memory', 'speed', '2000', '2,000', 'perf', 'benchmark', 'throughput'],
    summary: 'Technical improvements for responsiveness, throughput, and large boards.',
  },
  {
    label: 'UX & Interaction',
    keywords: ['mobile', 'touch', 'gesture', 'keyboard', 'shortcut', 'palette', 'ui', 'ux', 'design', 'zoom', 'pan', 'drag', 'cursor', 'accessibility', 'layout', 'qa'],
    summary: 'Enhancements to usability, canvas controls, and visual polish.',
  },
  {
    label: 'AI & Automation',
    keywords: ['ai', 'llm', 'cluster', 'summary', 'summarize', 'diagram', 'auto', 'smart', 'generate', 'copilot', 'facilitator', 'workflow', 'export', 'markdown'],
    summary: 'Intelligent workflows that synthesize notes and automate facilitation.',
  },
  {
    label: 'Collaboration & Alerts',
    keywords: ['slack', 'email', 'mention', 'notify', 'notification', 'comment', 'share', 'sync', 'realtime', 'real-time', 'crdt', 'offline', 'conflict', 'team', 'permission', 'role', 'review'],
    summary: 'Features supporting multiplayer teamwork, feedback, and notifications.',
  },
  {
    label: 'Reliability & Security',
    keywords: ['auth', 'jwt', 'security', 'backup', 'restore', 'version', 'history', 'downtime', 'bug', 'crash', 'deploy', 'rollout', 'test', 'monitor', 'log', 'postgres'],
    summary: 'Stability, access control, recovery, and operational excellence.',
  },
];

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'have', 'more', 'less',
  'when', 'what', 'will', 'your', 'our', 'about', 'make', 'need', 'want', 'like', 'very',
  'over', 'under', 'also', 'can', 'use', 'add', 'new', 'get', 'are', 'was', 'were', 'not',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export async function processClusterJob(notes: ClusterNoteInput[]): Promise<AIClusterResult> {
  if (notes.length === 0) {
    throw new Error('No sticky notes supplied for clustering');
  }

  // Try configured LLM first
  try {
    const llmRes = await callLLMForJson(
      `You are Mirro's AI workshop facilitator. Group sticky notes by semantic meaning into 2 to 6 clear themes.
Return ONLY valid JSON matching:
{
  "clusters": [{ "theme": "Short Label", "summary": "One sentence summary", "color": "#EEF2FF", "noteIds": ["id1", "id2"] }],
  "unassignedIds": []
}
Every input note id must appear in exactly one cluster (or unassignedIds). Use light pastel hex colors.`,
      JSON.stringify({ notes: notes.map((n) => ({ id: n.id, text: n.text })) }),
    );

    if (llmRes) {
      const candidate = {
        ...(llmRes.data as Record<string, unknown>),
        provider: llmRes.provider,
        model: llmRes.model,
      };
      const parsed = AIClusterResultSchema.safeParse(candidate);
      if (parsed.success) {
        return parsed.data;
      }
      console.warn('[ai:cluster] LLM output failed schema validation, falling back:', parsed.error.message);
    }
  } catch (err) {
    console.warn('[ai:cluster] LLM call failed, falling back to semantic engine:', err);
  }

  return clusterWithHeuristics(notes);
}

export function clusterWithHeuristics(notes: ClusterNoteInput[]): AIClusterResult {
  const buckets = new Map<string, { theme: string; summary: string; noteIds: string[] }>();
  const unassigned: ClusterNoteInput[] = [];

  for (const note of notes) {
    const lower = note.text.toLowerCase();
    const tokens = tokenize(note.text);
    let bestScore = 0;
    let bestLexicon: (typeof THEME_LEXICONS)[number] | null = null;

    for (const lex of THEME_LEXICONS) {
      let score = 0;
      for (const kw of lex.keywords) {
        if (lower.includes(kw)) score += 2;
        else if (tokens.some((t) => t.startsWith(kw.slice(0, 4)) && kw.length >= 4)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestLexicon = lex;
      }
    }

    if (bestLexicon && bestScore >= 1) {
      const existing = buckets.get(bestLexicon.label) ?? {
        theme: bestLexicon.label,
        summary: bestLexicon.summary,
        noteIds: [],
      };
      existing.noteIds.push(note.id);
      buckets.set(bestLexicon.label, existing);
    } else {
      unassigned.push(note);
    }
  }

  // Group remaining notes by shared tokens or into "General Ideas"
  if (unassigned.length > 0) {
    const freq = new Map<string, number>();
    for (const n of unassigned) {
      for (const tok of new Set(tokenize(n.text))) {
        freq.set(tok, (freq.get(tok) ?? 0) + 1);
      }
    }
    const topShared = Array.from(freq.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])[0]?.[0];

    const label = topShared
      ? `${topShared.charAt(0).toUpperCase()}${topShared.slice(1)} Topics`
      : buckets.size === 0
        ? 'Core Ideas'
        : 'Additional Ideas';

    buckets.set(label, {
      theme: label,
      summary: topShared
        ? `Notes centered around "${topShared}".`
        : 'Additional items captured during the session.',
      noteIds: unassigned.map((n) => n.id),
    });
  }

  const clusters = Array.from(buckets.values()).map((b, i) => ({
    theme: b.theme,
    summary: b.summary,
    color: CLUSTER_COLORS[i % CLUSTER_COLORS.length],
    noteIds: b.noteIds,
  }));

  return AIClusterResultSchema.parse({
    clusters,
    unassignedIds: [],
    provider: 'heuristic',
    model: 'mirro-semantic-v1',
  });
}
