import React, { useState } from 'react';
import {
  Sparkles,
  Layers,
  GitBranch,
  FileText,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Copy,
  Download,
} from 'lucide-react';
import type {
  AIClusterResult,
  AIDiagramResult,
  AIJobDTO,
  AISummaryResult,
  BoardObject,
} from '@mirro/shared';
import { useToast } from '../../state/ToastContext';

interface AIFacilitatorPanelProps {
  objects: BoardObject[];
  selectedIds: string[];
  jobs: AIJobDTO[];
  canEdit: boolean;
  running: boolean;
  onRunCluster: (noteIds: string[]) => Promise<void>;
  onRunDiagram: (prompt: string) => Promise<void>;
  onRunSummary: (focus?: string) => Promise<void>;
}

const DIAGRAM_PROMPTS = [
  'Draw the architecture of a URL shortener.',
  'Design a real-time chat system with WebSockets.',
  'Show an e-commerce checkout pipeline.',
  'Create a RAG & AI agent architecture diagram.',
];

export const AIFacilitatorPanel: React.FC<AIFacilitatorPanelProps> = ({
  objects,
  selectedIds,
  jobs,
  canEdit,
  running,
  onRunCluster,
  onRunDiagram,
  onRunSummary,
}) => {
  const { notify } = useToast();
  const [prompt, setPrompt] = useState('Draw the architecture of a URL shortener.');
  const [focus, setFocus] = useState('');

  const selectedStickies = objects.filter(
    (o) => o.type === 'sticky' && selectedIds.includes(o.id),
  );
  const allStickies = objects.filter((o) => o.type === 'sticky' && o.text.trim().length > 0);
  const clusterTargets = selectedStickies.length >= 2 ? selectedStickies : allStickies;

  const latestSummaryJob = jobs.find(
    (j) => j.type === 'summary' && j.status === 'completed' && j.result,
  );
  const summary = latestSummaryJob?.result as AISummaryResult | undefined;

  const latestClusterJob = jobs.find(
    (j) => j.type === 'cluster' && j.status === 'completed' && j.result,
  );
  const clusterRes = latestClusterJob?.result as AIClusterResult | undefined;

  const exportSummaryMarkdown = () => {
    if (!summary) return;
    const md = [
      `# Board Summary`,
      '',
      `> ${summary.headline}`,
      '',
      `## Main Discussion Points`,
      ...summary.discussionPoints.map((p) => `- ${p}`),
      '',
      ...(summary.keyDecisions.length
        ? [`## Key Decisions`, ...summary.keyDecisions.map((d) => `- ${d}`), '']
        : []),
      ...(summary.openQuestions.length
        ? [`## Open Questions`, ...summary.openQuestions.map((q) => `- ${q}`), '']
        : []),
      `## Action Items`,
      ...summary.actionItems.map(
        (a) => `- [ ] **[${a.priority.toUpperCase()}]** ${a.title} _(${a.owner ?? 'Unassigned'})_`,
      ),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mirro-board-summary.md';
    a.click();
    URL.revokeObjectURL(url);
    notify('Summary exported as Markdown', 'success');
  };

  return (
    <div className="h-full overflow-y-auto mirro-scroll p-3 space-y-4 select-text-allowed">
      {/* Header badge */}
      <div className="p-3 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Sparkles className="w-4 h-4" />
          Mirro AI Facilitator
        </div>
        <p className="text-[11px] text-indigo-100 mt-1 leading-relaxed">
          Jobs run asynchronously on the server and apply validated outputs directly to your live Yjs canvas.
        </p>
      </div>

      {/* A. Sticky Note Clustering */}
      <section className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
            <Layers className="w-3.5 h-3.5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">Sticky Note Clustering</h4>
            <p className="text-[10px] text-slate-500">
              {selectedStickies.length >= 2
                ? `${selectedStickies.length} selected sticky notes ready`
                : `Or cluster all ${allStickies.length} stickies on board`}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!canEdit || running || clusterTargets.length < 2}
          onClick={() => void onRunCluster(clusterTargets.map((s) => s.id))}
          className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
          {selectedStickies.length >= 2
            ? `Cluster ${selectedStickies.length} Selected`
            : `Cluster All (${allStickies.length}) Stickies`}
        </button>

        {clusterRes && (
          <div className="pt-1 flex flex-wrap gap-1">
            {clusterRes.clusters.map((c) => (
              <span
                key={c.theme}
                style={{ backgroundColor: c.color }}
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-indigo-900 border border-indigo-200/60"
              >
                {c.theme} ({c.noteIds.length})
              </span>
            ))}
          </div>
        )}
      </section>

      {/* B. Text-to-Diagram Generation */}
      <section className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
            <GitBranch className="w-3.5 h-3.5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">Text-to-Diagram</h4>
            <p className="text-[10px] text-slate-500">Generates editable shapes & connectors</p>
          </div>
        </div>

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe an architecture or workflow…"
          className="w-full px-2.5 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-500 outline-none resize-none"
        />

        <div className="flex flex-wrap gap-1">
          {DIAGRAM_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setPrompt(ex)}
              className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 transition-colors truncate max-w-full"
            >
              {ex.replace(/\.$/, '')}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={!canEdit || running || prompt.trim().length < 3}
          onClick={() => void onRunDiagram(prompt.trim())}
          className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          Generate Diagram on Canvas
        </button>
      </section>

      {/* C. Board Summary & Action Items */}
      <section className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
              <FileText className="w-3.5 h-3.5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">Summary & Action Items</h4>
              <p className="text-[10px] text-slate-500">Analyzes full board & comments</p>
            </div>
          </div>
          {summary && (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(summary.headline);
                  notify('Headline copied', 'success');
                }}
                title="Copy headline"
                className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={exportSummaryMarkdown}
                title="Export Markdown"
                className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <input
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          placeholder="Optional focus (e.g. launch blockers)"
          className="w-full px-2.5 py-1.5 text-xs rounded-xl bg-slate-50 border border-slate-200 outline-none focus:bg-white focus:border-emerald-500"
        />

        <button
          type="button"
          disabled={running}
          onClick={() => void onRunSummary(focus.trim() || undefined)}
          className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
          Summarize Board
        </button>

        {summary && (
          <div className="pt-2 space-y-3 border-t border-slate-100 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 text-slate-700 font-medium leading-relaxed">
              {summary.headline}
            </div>

            {summary.discussionPoints.length > 0 && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Main Discussion Points
                </div>
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  {summary.discussionPoints.map((pt, i) => (
                    <li key={i} className="leading-snug">{pt}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.keyDecisions.length > 0 && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Key Decisions
                </div>
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  {summary.keyDecisions.map((d, i) => (
                    <li key={i} className="leading-snug">{d}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.openQuestions.length > 0 && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Open Questions
                </div>
                <ul className="space-y-1 text-slate-600 list-disc pl-4">
                  {summary.openQuestions.map((q, i) => (
                    <li key={i} className="leading-snug">{q}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.actionItems.length > 0 && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Action Items
                </div>
                <div className="space-y-1.5">
                  {summary.actionItems.map((item, i) => (
                    <div
                      key={i}
                      className="p-2 rounded-lg border border-slate-200/80 bg-white flex flex-col gap-1"
                    >
                      <span className="text-[11px] font-medium text-slate-800 leading-snug">
                        {item.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                            item.priority === 'high'
                              ? 'bg-rose-50 text-rose-700'
                              : item.priority === 'medium'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.priority}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {item.owner || 'Unassigned'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="text-[10px] text-slate-400">
              Engine: {summary.provider} / {summary.model}
            </div>
          </div>
        )}
      </section>

      {/* Recent async job activity */}
      {jobs.length > 0 && (
        <section className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
            Recent AI Jobs
          </div>
          {jobs.slice(0, 5).map((j) => (
            <div
              key={j.id}
              className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2 text-[11px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {j.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                ) : j.status === 'failed' ? (
                  <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                ) : (
                  <Loader2 className="w-3.5 h-3.5 text-indigo-500 animate-spin shrink-0" />
                )}
                <span className="font-semibold capitalize text-slate-700 truncate">
                  {j.type === 'diagram'
                    ? (j.result as AIDiagramResult | null)?.title || 'Diagram'
                    : j.type}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 capitalize shrink-0">{j.status}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
