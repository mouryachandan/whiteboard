import React from 'react';
import {
  Trash2,
  Copy,
  Lock,
  Unlock,
  BringToFront,
  SendToBack,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import {
  STICKY_COLORS,
  SHAPE_PALETTE,
  STROKE_PALETTE,
  type BoardObject,
  type ConnectorStyle,
} from '@mirro/shared';

interface SelectionInspectorProps {
  selected: BoardObject[];
  canEdit: boolean;
  canComment: boolean;
  onPatchMany: (changes: Partial<BoardObject> & Record<string, unknown>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onReorder: (pos: 'front' | 'back') => void;
  onComment: () => void;
  onClusterSelected: () => void;
}

export const SelectionInspector: React.FC<SelectionInspectorProps> = ({
  selected,
  canEdit,
  canComment,
  onPatchMany,
  onDelete,
  onDuplicate,
  onReorder,
  onComment,
  onClusterSelected,
}) => {
  if (selected.length === 0) return null;

  const first = selected[0];
  const allStickies = selected.every((o) => o.type === 'sticky');
  const isConnector = selected.every((o) => o.type === 'connector');
  const isLocked = selected.every((o) => o.locked);
  const fills = allStickies ? STICKY_COLORS : SHAPE_PALETTE;

  return (
    <div className="animate-fade-in absolute top-3 md:top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 max-w-[calc(100vw-16px)] overflow-x-auto no-scrollbar bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-float whitespace-nowrap">
      <span className="text-xs font-semibold text-slate-500 px-1.5 border-r border-slate-200 shrink-0">
        {selected.length === 1 ? first.type : `${selected.length} selected`}
      </span>

      {canEdit && !isConnector && (
        <div className="flex items-center gap-1 pr-2 border-r border-slate-200">
          {fills.slice(0, 7).map((color) => (
            <button
              key={color}
              type="button"
              onClick={() =>
                onPatchMany({
                  fill: color,
                  ...(color === '#0F172A' ? { textColor: '#FFFFFF' } : {}),
                })
              }
              title={`Fill ${color}`}
              style={{ backgroundColor: color }}
              className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${
                first.fill === color ? 'ring-2 ring-indigo-500 ring-offset-1 border-white' : 'border-slate-300/80'
              }`}
            />
          ))}
        </div>
      )}

      {canEdit && isConnector && (
        <>
          <div className="flex items-center gap-1 pr-2 border-r border-slate-200">
            {STROKE_PALETTE.slice(0, 6).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onPatchMany({ stroke: c })}
                style={{ backgroundColor: c }}
                className="w-5 h-5 rounded-full border border-white shadow-sm hover:scale-110 transition-transform"
              />
            ))}
          </div>
          <select
            value={(first as { connectorStyle?: ConnectorStyle }).connectorStyle ?? 'curved'}
            onChange={(e) => onPatchMany({ connectorStyle: e.target.value as ConnectorStyle })}
            className="text-xs font-medium text-slate-700 bg-slate-100 rounded-lg px-2 py-1 outline-none"
          >
            <option value="curved">Curved</option>
            <option value="straight">Straight</option>
            <option value="orthogonal">Elbow</option>
          </select>
        </>
      )}

      {canEdit && allStickies && selected.length >= 2 && (
        <button
          type="button"
          onClick={onClusterSelected}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          AI Cluster
        </button>
      )}

      {canComment && selected.length === 1 && (
        <button
          type="button"
          onClick={onComment}
          title="Comment on object"
          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-indigo-600 transition-colors"
        >
          <MessageSquarePlus className="w-4 h-4" />
        </button>
      )}

      {canEdit && (
        <>
          <button
            type="button"
            onClick={() => onReorder('front')}
            title="Bring to front"
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <BringToFront className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onReorder('back')}
            title="Send to back"
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <SendToBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onPatchMany({ locked: !isLocked })}
            title={isLocked ? 'Unlock' : 'Lock'}
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            {isLocked ? <Lock className="w-4 h-4 text-amber-600" /> : <Unlock className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            title="Duplicate (Ctrl+D)"
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Delete"
            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </>
      )}
    </div>
  );
};
