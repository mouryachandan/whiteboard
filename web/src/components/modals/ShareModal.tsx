import React, { useEffect, useState } from 'react';
import { X, Link2, Copy, Trash2, UserPlus, Check } from 'lucide-react';
import type { BoardDTO, CollaboratorDTO, Role, ShareLinkDTO } from '@mirro/shared';
import { api } from '../../lib/api';
import { useToast } from '../../state/ToastContext';

interface ShareModalProps {
  board: BoardDTO;
  isOwner: boolean;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ board, isOwner, onClose }) => {
  const { notify } = useToast();
  const [collaborators, setCollaborators] = useState<CollaboratorDTO[]>([]);
  const [links, setLinks] = useState<ShareLinkDTO[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('editor');
  const [linkRole, setLinkRole] = useState<'editor' | 'commenter' | 'viewer'>('viewer');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const collabRes = await api.boards.collaborators(board.id);
      setCollaborators(collabRes.collaborators);
      if (isOwner) {
        const linkRes = await api.boards.listShareLinks(board.id);
        setLinks(linkRes.links);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load sharing settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [board.id]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    try {
      await api.boards.inviteMember(board.id, inviteEmail.trim(), inviteRole);
      setInviteEmail('');
      notify('Collaborator invited', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Invite failed', 'error');
    }
  };

  const handleRoleChange = async (userId: string, role: Role) => {
    try {
      await api.boards.updateMemberRole(board.id, userId, role);
      setCollaborators((prev) =>
        prev.map((c) => (c.userId === userId ? { ...c, role } : c)),
      );
      notify(`Updated role to ${role}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Role update failed', 'error');
    }
  };

  const handleCreateLink = async () => {
    try {
      const res = await api.boards.createShareLink(board.id, linkRole);
      setLinks((prev) => [res.link, ...prev]);
      notify('Share link created', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create link', 'error');
    }
  };

  const handleCopy = async (link: ShareLinkDTO) => {
    const url = `${window.location.origin}/?join=${link.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    notify('Share link copied to clipboard', 'success');
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handleRevoke = async (linkId: string) => {
    try {
      await api.boards.revokeShareLink(board.id, linkId);
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
      notify('Link revoked', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Revoke failed', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-3 sm:p-4 select-text-allowed">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-float border border-slate-200 overflow-hidden animate-fade-in max-h-[90dvh] flex flex-col">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold text-slate-900">Share “{board.name}”</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Permissions are enforced in real time on both API & WebSocket sync.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 overflow-y-auto mirro-scroll flex-1">
          {isOwner && (
            <form onSubmit={handleInvite} className="space-y-2">
              <label className="text-xs font-semibold text-slate-700">Invite by email</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl border border-slate-300 outline-none focus:border-indigo-500"
                />
                <div className="flex gap-2">
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as Role)}
                    className="flex-1 sm:flex-none px-2.5 py-2 text-xs rounded-xl border border-slate-300 bg-white outline-none"
                  >
                    <option value="editor">Editor</option>
                    <option value="commenter">Commenter</option>
                    <option value="viewer">Viewer</option>
                    <option value="owner">Owner</option>
                  </select>
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Invite
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Collaborators */}
          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">
              People with access ({collaborators.length})
            </div>
            {loading ? (
              <div className="text-xs text-slate-400 py-3">Loading collaborators…</div>
            ) : (
              <div className="space-y-2">
                {collaborators.map((c) => (
                  <div
                    key={c.userId}
                    className="flex items-center justify-between gap-2 py-1.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        style={{ backgroundColor: c.avatarColor }}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                      >
                        {c.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">{c.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">{c.email}</div>
                      </div>
                    </div>
                    {isOwner && c.source !== 'owner' ? (
                      <select
                        value={c.role}
                        onChange={(e) => void handleRoleChange(c.userId, e.target.value as Role)}
                        className="px-2 py-1 text-xs rounded-lg border border-slate-200 bg-slate-50 font-medium text-slate-700 outline-none"
                      >
                        <option value="editor">Editor</option>
                        <option value="commenter">Commenter</option>
                        <option value="viewer">Viewer</option>
                        <option value="owner">Owner</option>
                      </select>
                    ) : (
                      <span className="text-xs font-semibold text-slate-500 capitalize px-2">
                        {c.role}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Share Links */}
          {isOwner && (
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-indigo-600" />
                  Share links
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={linkRole}
                    onChange={(e) => setLinkRole(e.target.value as typeof linkRole)}
                    className="px-2 py-1 text-xs rounded-lg border border-slate-200 bg-white outline-none"
                  >
                    <option value="viewer">Viewer link</option>
                    <option value="commenter">Commenter link</option>
                    <option value="editor">Editor link</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleCreateLink()}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    Generate
                  </button>
                </div>
              </div>

              {links.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No active share links. Generate one to invite collaborators.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {links.map((link) => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono text-slate-600 truncate">
                          ?join={link.token.slice(0, 14)}…
                        </div>
                        <div className="text-[10px] text-slate-400 capitalize">
                          Role: {link.role}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy(link)}
                          className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1"
                        >
                          {copiedId === link.id ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevoke(link.id)}
                          title="Revoke link"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
