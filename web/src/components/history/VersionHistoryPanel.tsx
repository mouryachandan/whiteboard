import React, { useState } from 'react';
import { History, Camera, RotateCcw, Sparkles, Clock } from 'lucide-react';
import type { BoardVersionDTO } from '@mirro/shared';

interface VersionHistoryPanelProps {
  versions: BoardVersionDTO[];
  canEdit: boolean;
  onCreateSnapshot: (label: string) => Promise<void>;
  onRestoreVersion: (versionId: string) => Promise<void>;
}

const TRIGGER_BADGE: Record<BoardVersionDTO['trigger'], string> = {
  manual: 'bg-indigo-50 text-indigo-700',
  auto: 'bg-slate-100 text-slate-600',
  ai: 'bg-violet-50 text-violet-700',
  restore: 'bg-amber-50 text-amber-700',
};

export const VersionHistoryPanel: React.FC<VersionHistoryPanelProps> = ({
  versions,
  canEdit,
  onCreateSnapshot,
  onRestoreVersion,
}) => {
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreateSnapshot(label.trim() || 'Manual checkpoint');
      setLabel('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {canEdit && (
        <form onSubmit={handleSave} className="p-3 border-b border-slate-100 space-y-2 bg-slate-50/50">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Version name (e.g. Pre-review)"
            className="w-full px-2.5 py-1.5 text-xs rounded-xl bg-white border border-slate-300 outline-none focus:border-indigo-500 select-text-allowed"
          />
          <button
            type="submit"
            disabled={saving}
            className="w-full py-1.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Camera className="w-3.5 h-3.5" />
            Save Snapshot
          </button>
        </form>
      )}

      <div className="flex-1 overflow-y-auto mirro-scroll p-3 space-y-2">
        {versions.length === 0 ? (
          <div className="text-center py-10 px-4">
            <History className="w-7 h-7 text-slate-300 mx-auto mb-2" />
            <p className="text-xs text-slate-500">No snapshots recorded yet.</p>
          </div>
        ) : (
          versions.map((v) => (
            <div
              key={v.id}
              className="p-3 rounded-xl bg-white border border-slate-200 shadow-sm space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900">v{v.versionNumber}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase flex items-center gap-0.5 ${TRIGGER_BADGE[v.trigger]}`}
                    >
                      {v.trigger === 'ai' && <Sparkles className="w-2.5 h-2.5" />}
                      {v.trigger}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 font-medium mt-0.5 truncate">{v.label}</p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          `Restore board to v${v.versionNumber} (${v.label})? Current state will be backed up automatically.`,
                        )
                      ) {
                        void onRestoreVersion(v.id);
                      }
                    }}
                    title="Restore this version"
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(v.createdAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <span>
                  {v.objectCount} objs · {(v.byteSize / 1024).toFixed(1)} KB
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
