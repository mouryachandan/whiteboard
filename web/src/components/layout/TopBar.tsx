import React, { useState, useRef, useEffect } from 'react';
import {
  Layers,
  PanelLeft,
  PanelRight,
  Undo2,
  Redo2,
  Share2,
  Bell,
  Wifi,
  WifiOff,
  Lock,
  LogOut,
  Sparkles,
  Check,
} from 'lucide-react';
import type { BoardDTO, NotificationDTO, Role, UserSummary } from '@mirro/shared';
import type { PeerState, SyncStatus } from '../../lib/yjsClient';
import { NotificationsPopover } from '../modals/NotificationsPopover';

interface TopBarProps {
  user: UserSummary;
  board: BoardDTO | null;
  role: Role | null;
  syncStatus: SyncStatus;
  peers: PeerState[];
  canUndo: boolean;
  canRedo: boolean;
  canEdit: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  notifications: NotificationDTO[];
  unreadCount: number;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onOpenAI: () => void;
  onRenameBoard: (name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenShare: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectNotification: (n: NotificationDTO) => void;
  onLogout: () => void;
}

const ROLE_BADGE: Record<Role, string> = {
  owner: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  editor: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  commenter: 'bg-amber-50 text-amber-700 border-amber-200',
  viewer: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const TopBar: React.FC<TopBarProps> = ({
  user,
  board,
  role,
  syncStatus,
  peers,
  canUndo,
  canRedo,
  canEdit,
  leftOpen,
  rightOpen,
  notifications,
  unreadCount,
  onToggleLeft,
  onToggleRight,
  onOpenAI,
  onRenameBoard,
  onUndo,
  onRedo,
  onOpenShare,
  onMarkRead,
  onMarkAllRead,
  onSelectNotification,
  onLogout,
}) => {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setShowProfile(false);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const uniquePeers = peers.filter(
    (p, idx, arr) => arr.findIndex((x) => x.state.user.id === p.state.user.id) === idx,
  );

  const commitTitle = () => {
    setEditingTitle(false);
    if (board && draftTitle.trim() && draftTitle.trim() !== board.name) {
      onRenameBoard(draftTitle.trim());
    }
  };

  return (
    <header className="h-14 px-2 sm:px-3 bg-white/95 backdrop-blur-md border-b border-slate-200/80 flex items-center justify-between gap-1 sm:gap-2 z-30 shrink-0">
      {/* Left group */}
      <div className="flex items-center gap-1 sm:gap-2 min-w-0">
        <button
          type="button"
          onClick={onToggleLeft}
          title={leftOpen ? 'Hide sidebar' : 'Show workspaces & boards'}
          className={`p-2 rounded-lg transition-colors shrink-0 ${
            leftOpen ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 pr-1.5 sm:pr-2 border-r border-slate-200 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-sm">
            <Layers className="w-4 h-4" />
          </div>
          <span className="hidden sm:inline font-bold text-sm tracking-tight text-slate-900">
            Mirro
          </span>
        </div>

        {board && (
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {editingTitle ? (
              <div className="flex items-center gap-1">
                <input
                  autoFocus
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTitle();
                    if (e.key === 'Escape') setEditingTitle(false);
                  }}
                  className="px-2 py-1 text-sm font-semibold rounded-md border border-indigo-400 outline-none bg-white w-32 sm:w-48 md:w-60 select-text-allowed"
                />
                <button onClick={commitTitle} className="p-1 text-indigo-600">
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  setDraftTitle(board.name);
                  setEditingTitle(true);
                }}
                className="text-xs sm:text-sm font-semibold text-slate-900 hover:bg-slate-100 px-1.5 sm:px-2 py-1 rounded-md truncate max-w-[110px] sm:max-w-[200px] md:max-w-[280px] transition-colors disabled:hover:bg-transparent"
              >
                {board.name}
              </button>
            )}

            {role && (
              <span
                className={`hidden md:inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize ${ROLE_BADGE[role]}`}
              >
                {role}
              </span>
            )}

            {/* Live sync / offline badge */}
            <div
              title={
                syncStatus === 'synced'
                  ? 'Real-time sync active (IndexedDB offline cache enabled)'
                  : syncStatus === 'offline'
                    ? 'Offline — edits are saved locally and will auto-merge when reconnected'
                    : syncStatus === 'readonly'
                      ? 'Read-only access enforced by server'
                      : 'Connecting…'
              }
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                syncStatus === 'synced'
                  ? 'bg-emerald-50 text-emerald-700'
                  : syncStatus === 'offline'
                    ? 'bg-amber-50 text-amber-700'
                    : syncStatus === 'readonly'
                      ? 'bg-slate-100 text-slate-600'
                      : 'bg-indigo-50 text-indigo-600'
              }`}
            >
              {syncStatus === 'synced' && <Wifi className="w-3 h-3" />}
              {syncStatus === 'offline' && <WifiOff className="w-3 h-3" />}
              {syncStatus === 'readonly' && <Lock className="w-3 h-3" />}
              <span className="capitalize">
                {syncStatus === 'readonly' ? 'View only' : syncStatus}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Right group */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {board && canEdit && (
          <div className="hidden md:flex items-center gap-0.5 pr-2 border-r border-slate-200">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Undo my edits (Ctrl+Z)"
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 transition-colors"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Redo my edits (Ctrl+Shift+Z)"
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 transition-colors"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Online collaborator avatars */}
        <div className="hidden sm:flex items-center -space-x-2 mr-1">
          <div
            title={`${user.name} (You)`}
            style={{ backgroundColor: user.avatarColor }}
            className="w-7 h-7 rounded-full border-2 border-white flex items-center justify-center text-[11px] font-bold text-white shadow-sm ring-1 ring-slate-200"
          >
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          {uniquePeers.slice(0, 4).map((p) => (
            <div
              key={p.state.user.id}
              title={`${p.state.user.name} (${p.state.user.role})`}
              style={{ backgroundColor: p.state.user.color }}
              className="w-7 h-7 rounded-full border-2 border-white flex items-center justify-center text-[11px] font-bold text-white shadow-sm"
            >
              {p.state.user.name.slice(0, 1).toUpperCase()}
            </div>
          ))}
          {uniquePeers.length > 4 && (
            <div className="w-7 h-7 rounded-full border-2 border-white bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center">
              +{uniquePeers.length - 4}
            </div>
          )}
        </div>

        {board && (
          <>
            <button
              type="button"
              onClick={onOpenAI}
              title="AI Facilitator"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-indigo-50 to-violet-50 hover:from-indigo-100 hover:to-violet-100 border border-indigo-200/70 text-indigo-700 text-xs font-semibold transition-all"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">AI Facilitator</span>
              <span className="lg:hidden">AI</span>
            </button>

            <button
              type="button"
              onClick={onOpenShare}
              title="Share board"
              className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </>
        )}

        {/* Notifications bell */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowNotifs((v) => !v)}
            title="Notifications"
            className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          {showNotifs && (
            <NotificationsPopover
              notifications={notifications}
              onMarkRead={onMarkRead}
              onMarkAllRead={onMarkAllRead}
              onSelect={(n) => {
                onSelectNotification(n);
                setShowNotifs(false);
              }}
              onClose={() => setShowNotifs(false)}
            />
          )}
        </div>

        <button
          type="button"
          onClick={onToggleRight}
          title={rightOpen ? 'Hide side panel' : 'Show Comments, AI & History'}
          className={`p-2 rounded-lg transition-colors ${
            rightOpen ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>

        {/* User menu */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => setShowProfile((v) => !v)}
            className="flex items-center gap-2 pl-1 pr-1.5 py-1 rounded-full hover:bg-slate-100 transition-colors"
          >
            <div
              style={{ backgroundColor: user.avatarColor }}
              className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white"
            >
              {user.name.slice(0, 1).toUpperCase()}
            </div>
          </button>
          {showProfile && (
            <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-float py-1.5 z-50 animate-fade-in">
              <div className="px-3.5 py-2 border-b border-slate-100">
                <div className="text-sm font-semibold text-slate-900 truncate">{user.name}</div>
                <div className="text-xs text-slate-500 truncate">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
