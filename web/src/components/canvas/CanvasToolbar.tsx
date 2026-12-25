import React from 'react';
import {
  MousePointer2,
  Hand,
  StickyNote,
  Square,
  Circle,
  Type,
  ArrowUpRight,
  Frame,
} from 'lucide-react';
import type { CanvasTool } from './WhiteboardCanvas';

interface CanvasToolbarProps {
  tool: CanvasTool;
  setTool: (tool: CanvasTool) => void;
  canEdit: boolean;
}

const TOOLS: Array<{
  id: CanvasTool;
  label: string;
  shortcut: string;
  icon: React.FC<{ className?: string }>;
  requiresEdit?: boolean;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { id: 'pan', label: 'Pan', shortcut: 'H', icon: Hand },
  { id: 'sticky', label: 'Sticky note', shortcut: 'S', icon: StickyNote, requiresEdit: true },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: Square, requiresEdit: true },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: Circle, requiresEdit: true },
  { id: 'text', label: 'Text', shortcut: 'T', icon: Type, requiresEdit: true },
  { id: 'connector', label: 'Arrow / Connector', shortcut: 'A', icon: ArrowUpRight, requiresEdit: true },
  { id: 'frame', label: 'Frame', shortcut: 'F', icon: Frame, requiresEdit: true },
];

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({ tool, setTool, canEdit }) => {
  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 md:bottom-auto md:left-4 md:top-1/2 md:-translate-y-1/2 md:translate-x-0 z-20 flex flex-row md:flex-col gap-1 p-1 sm:p-1.5 max-w-[calc(100vw-20px)] overflow-x-auto no-scrollbar bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-float">
      {TOOLS.map((t) => {
        const Icon = t.icon;
        const active = tool === t.id;
        const disabled = Boolean(t.requiresEdit && !canEdit);
        return (
          <React.Fragment key={t.id}>
            {t.id === 'sticky' && (
              <div className="mx-0.5 w-px md:w-auto md:h-px md:my-0.5 md:mx-1 bg-slate-200/80 self-stretch md:self-auto" />
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => setTool(t.id)}
              title={disabled ? `${t.label} (read-only)` : `${t.label} (${t.shortcut})`}
              className={`group relative shrink-0 w-9 h-9 md:w-10 md:h-10 flex items-center justify-center rounded-xl transition-all ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : disabled
                    ? 'text-slate-300 cursor-not-allowed'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-[17px] h-[17px] md:w-[18px] md:h-[18px]" />
              <span className="hidden md:block pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 whitespace-nowrap px-2 py-1 rounded-md bg-slate-900 text-white text-xs font-medium shadow-lg">
                {t.label}
                <span className="ml-1.5 text-slate-400 font-mono text-[10px]">{t.shortcut}</span>
              </span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
};
