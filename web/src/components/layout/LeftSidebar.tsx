import React, { useState } from 'react';
import {
  FolderPlus,
  Plus,
  LayoutGrid,
  Trash2,
  Folder,
  ChevronRight,
  ChevronDown,
  X,
} from 'lucide-react';
import type { BoardDTO, WorkspaceDTO } from '@mirro/shared';

interface LeftSidebarProps {
  workspaces: WorkspaceDTO[];
  boards: BoardDTO[];
  activeWorkspaceId: string | null;
  activeBoardId: string | null;
  onCloseMobile?: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectBoard: (board: BoardDTO) => void;
  onCreateWorkspace: (name: string) => Promise<void>;
  onDeleteWorkspace: (workspaceId: string) => Promise<void>;
  onCreateBoard: (
    workspaceId: string,
    name: string,
    template: 'blank' | 'brainstorm' | 'architecture' | 'retro',
  ) => Promise<void>;
  onDeleteBoard: (boardId: string) => Promise<void>;
}

const BOARD_COLORS = ['#4F46E5', '#2563EB', '#059669', '#D97706', '#DB2777', '#7C3AED'];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  workspaces,
  boards,
  activeWorkspaceId,
  activeBoardId,
  onCloseMobile,
  onSelectWorkspace,
  onSelectBoard,
  onCreateWorkspace,
  onDeleteWorkspace,
  onCreateBoard,
  onDeleteBoard,
}) => {
  const [newWsName, setNewWsName] = useState('');
  const [addingWs, setAddingWs] = useState(false);
  const [addingBoard, setAddingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');
  const [template, setTemplate] = useState<'blank' | 'brainstorm' | 'architecture' | 'retro'>(
    'brainstorm',
  );
  const [expanded, setExpanded] = useState(true);

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  const handleWsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    await onCreateWorkspace(newWsName.trim());
    setNewWsName('');
    setAddingWs(false);
  };

  const handleBoardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWs || !newBoardName.trim()) return;
    await onCreateBoard(activeWs.id, newBoardName.trim(), template);
    setNewBoardName('');
    setAddingBoard(false);
  };

  return (
    <aside className="w-72 max-w-[85vw] lg:w-64 bg-white border-r border-slate-200/80 flex flex-col shrink-0 h-full overflow-hidden">
      {onCloseMobile && (
        <div className="lg:hidden px-3 py-2 border-b border-slate-100 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800">Workspaces & Boards</span>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Workspaces section */}
      <div className="p-3 border-b border-slate-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Workspaces
          </span>
          <button
            type="button"
            onClick={() => setAddingWs((v) => !v)}
            title="New workspace"
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-indigo-600 transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>

        {addingWs && (
          <form onSubmit={handleWsSubmit} className="mb-2 flex gap-1.5">
            <input
              autoFocus
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="Workspace name"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-indigo-300 outline-none focus:ring-2 focus:ring-indigo-100 select-text-allowed"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              Add
            </button>
          </form>
        )}

        <div className="space-y-0.5 max-h-40 overflow-y-auto mirro-scroll">
          {workspaces.map((ws) => {
            const active = ws.id === activeWs?.id;
            return (
              <div
                key={ws.id}
                onClick={() => onSelectWorkspace(ws.id)}
                className={`group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${
                  active
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Folder className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span className="text-xs font-medium truncate">{ws.name}</span>
                </div>
                {ws.role === 'owner' && workspaces.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`Delete workspace "${ws.name}" and all its boards?`)) {
                        void onDeleteWorkspace(ws.id);
                      }
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Boards section */}
      <div className="flex-1 flex flex-col min-h-0 p-3">
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-600"
          >
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            Boards ({boards.length})
          </button>
          {activeWs && (activeWs.role === 'owner' || activeWs.role === 'editor') && (
            <button
              type="button"
              onClick={() => setAddingBoard((v) => !v)}
              title="New board"
              className="p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-indigo-600 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {addingBoard && activeWs && (
          <form
            onSubmit={handleBoardSubmit}
            className="mb-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 animate-fade-in"
          >
            <input
              autoFocus
              value={newBoardName}
              onChange={(e) => setNewBoardName(e.target.value)}
              placeholder="Board title"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white border border-slate-300 outline-none focus:border-indigo-500 select-text-allowed"
            />
            <select
              value={template}
              onChange={(e) => setTemplate(e.target.value as typeof template)}
              className="w-full px-2 py-1.5 text-xs rounded-lg bg-white border border-slate-300 outline-none"
            >
              <option value="brainstorm">Template: Brainstorm Stickies</option>
              <option value="architecture">Template: System Architecture</option>
              <option value="retro">Template: Sprint Retrospective</option>
              <option value="blank">Template: Blank Canvas</option>
            </select>
            <div className="flex gap-1.5">
              <button
                type="submit"
                className="flex-1 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                Create Board
              </button>
              <button
                type="button"
                onClick={() => setAddingBoard(false)}
                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-600"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {expanded && (
          <div className="flex-1 overflow-y-auto mirro-scroll space-y-1">
            {boards.length === 0 ? (
              <div className="text-center py-8 px-3">
                <LayoutGrid className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                <p className="text-xs text-slate-500">No boards yet in this workspace.</p>
              </div>
            ) : (
              boards.map((board, idx) => {
                const active = board.id === activeBoardId;
                const dotColor = board.thumbnailColor || BOARD_COLORS[idx % BOARD_COLORS.length];
                return (
                  <div
                    key={board.id}
                    onClick={() => onSelectBoard(board)}
                    className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition-all ${
                      active
                        ? 'bg-indigo-50/90 text-indigo-900 border border-indigo-200/80 shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{ backgroundColor: dotColor }}
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{board.name}</div>
                        <div className="text-[10px] text-slate-400 capitalize">
                          {board.role}
                          {typeof board.objectCount === 'number' && board.objectCount > 0
                            ? ` · ${board.objectCount} objs`
                            : ''}
                        </div>
                      </div>
                    </div>
                    {board.role === 'owner' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (confirm(`Delete board "${board.name}"?`)) {
                            void onDeleteBoard(board.id);
                          }
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Keyboard cheat sheet footer */}
      <div className="hidden sm:block p-3 border-t border-slate-100 bg-slate-50/60 text-[10px] text-slate-500 space-y-1">
        <div className="font-semibold text-slate-600 mb-1">Quick Shortcuts</div>
        <div className="flex justify-between"><span>Sticky / Rect / Ellipse</span><span className="font-mono">S / R / O</span></div>
        <div className="flex justify-between"><span>Text / Arrow / Frame</span><span className="font-mono">T / A / F</span></div>
        <div className="flex justify-between"><span>Pan / Undo / Redo</span><span className="font-mono">Space / ⌘Z</span></div>
      </div>
    </aside>
  );
};
