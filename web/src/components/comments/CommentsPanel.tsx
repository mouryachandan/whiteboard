import React, { useState } from 'react';
import {
  Send,
  CheckCircle2,
  RotateCcw,
  Trash2,
  MessageSquare,
  CornerDownRight,
  Target,
} from 'lucide-react';
import type { BoardObject, CollaboratorDTO, CommentThreadDTO } from '@mirro/shared';

interface CommentsPanelProps {
  comments: CommentThreadDTO[];
  collaborators: CollaboratorDTO[];
  selectedObjectId: string | null;
  objectsById: Map<string, BoardObject>;
  canComment: boolean;
  currentUserId: string;
  isOwner: boolean;
  onCreateComment: (body: string, objectId: string | null) => Promise<void>;
  onReply: (commentId: string, body: string) => Promise<void>;
  onToggleResolved: (commentId: string, resolved: boolean) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  onFocusObject: (objectId: string) => void;
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({
  comments,
  collaborators,
  selectedObjectId,
  objectsById,
  canComment,
  currentUserId,
  isOwner,
  onCreateComment,
  onReply,
  onToggleResolved,
  onDelete,
  onFocusObject,
}) => {
  const [body, setBody] = useState('');
  const [attachToSelected, setAttachToSelected] = useState(true);
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  const selectedObj = selectedObjectId ? objectsById.get(selectedObjectId) : null;

  const filtered = comments.filter((c) => {
    if (filter === 'open') return !c.resolved;
    if (filter === 'resolved') return c.resolved;
    return true;
  });

  const handleDraftChange = (value: string) => {
    setBody(value);
    const match = value.match(/@([a-zA-Z0-9._-]*)$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);
  };

  const insertMention = (c: CollaboratorDTO) => {
    const handle = c.email.split('@')[0];
    setBody((prev) => prev.replace(/@([a-zA-Z0-9._-]*)$/, `@${handle} `));
    setMentionQuery(null);
  };

  const matchingMentions =
    mentionQuery !== null
      ? collaborators
          .filter(
            (c) =>
              c.name.toLowerCase().includes(mentionQuery) ||
              c.email.toLowerCase().includes(mentionQuery),
          )
          .slice(0, 5)
      : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    await onCreateComment(body.trim(), attachToSelected && selectedObjectId ? selectedObjectId : null);
    setBody('');
    setMentionQuery(null);
  };

  const handleReplySubmit = async (commentId: string) => {
    if (!replyBody.trim()) return;
    await onReply(commentId, replyBody.trim());
    setReplyBody('');
    setReplyingTo(null);
  };

  const renderBodyWithMentions = (text: string) => {
    const parts = text.split(/(@[a-zA-Z0-9._-]{2,40})/g);
    return parts.map((part, i) =>
      part.startsWith('@') ? (
        <span key={i} className="text-indigo-600 font-semibold bg-indigo-50 px-1 rounded">
          {part}
        </span>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      ),
    );
  };

  return (
    <div className="flex flex-col h-full">
      {/* Filter tabs */}
      <div className="px-3 pt-2.5 pb-2 border-b border-slate-100 flex items-center gap-1">
        {(['open', 'resolved', 'all'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize transition-colors ${
              filter === f
                ? 'bg-slate-900 text-white'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Threads list */}
      <div className="flex-1 overflow-y-auto mirro-scroll p-3 space-y-3">
        {filtered.length === 0 ? (
          <div className="text-center py-10 px-4">
            <MessageSquare className="w-7 h-7 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-medium text-slate-500">No {filter === 'all' ? '' : filter} comments yet.</p>
            <p className="text-[11px] text-slate-400 mt-1">
              Select any object and use @name to notify teammates.
            </p>
          </div>
        ) : (
          filtered.map((thread) => {
            const attached = thread.objectId ? objectsById.get(thread.objectId) : null;
            return (
              <div
                key={thread.id}
                className={`p-3 rounded-xl border transition-all select-text-allowed ${
                  thread.resolved
                    ? 'bg-slate-50 border-slate-200/70 opacity-75'
                    : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      style={{ backgroundColor: thread.authorColor }}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                    >
                      {thread.authorName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {thread.authorName}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(thread.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {canComment && (
                      <button
                        type="button"
                        onClick={() => void onToggleResolved(thread.id, !thread.resolved)}
                        title={thread.resolved ? 'Reopen thread' : 'Resolve thread'}
                        className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50"
                      >
                        {thread.resolved ? (
                          <RotateCcw className="w-3.5 h-3.5" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    {(thread.authorId === currentUserId || isOwner) && (
                      <button
                        type="button"
                        onClick={() => void onDelete(thread.id)}
                        title="Delete comment"
                        className="p-1 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {thread.objectId && (
                  <button
                    type="button"
                    onClick={() => onFocusObject(thread.objectId!)}
                    className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-50 text-[10px] font-medium text-slate-600 hover:text-indigo-700 max-w-full truncate"
                  >
                    <Target className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {attached
                        ? attached.type === 'frame'
                          ? `Frame: ${attached.title}`
                          : attached.text || `${attached.type}`
                        : 'Linked object'}
                    </span>
                  </button>
                )}

                <p className="mt-2 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {renderBodyWithMentions(thread.body)}
                </p>

                {/* Replies */}
                {thread.replies.length > 0 && (
                  <div className="mt-2.5 pl-3 border-l-2 border-slate-100 space-y-2">
                    {thread.replies.map((r) => (
                      <div key={r.id} className="text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-800">{r.authorName}</span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(r.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5 whitespace-pre-wrap">
                          {renderBodyWithMentions(r.body)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {canComment && (
                  <div className="mt-2 pt-2 border-t border-slate-100">
                    {replyingTo === thread.id ? (
                      <div className="flex gap-1.5">
                        <input
                          autoFocus
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleReplySubmit(thread.id);
                            if (e.key === 'Escape') setReplyingTo(null);
                          }}
                          placeholder="Write a reply (@mention)…"
                          className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-slate-300 outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => void handleReplySubmit(thread.id)}
                          className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold"
                        >
                          Reply
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReplyingTo(thread.id)}
                        className="text-[11px] font-medium text-slate-500 hover:text-indigo-600 flex items-center gap-1"
                      >
                        <CornerDownRight className="w-3 h-3" />
                        Reply
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      {canComment ? (
        <form onSubmit={handleSubmit} className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2 relative">
          {matchingMentions.length > 0 && (
            <div className="absolute bottom-full left-3 right-3 mb-1 bg-white border border-slate-200 rounded-xl shadow-float overflow-hidden z-20">
              {matchingMentions.map((c) => (
                <button
                  key={c.userId}
                  type="button"
                  onClick={() => insertMention(c)}
                  className="w-full px-3 py-1.5 text-left text-xs hover:bg-indigo-50 flex items-center gap-2"
                >
                  <span
                    style={{ backgroundColor: c.avatarColor }}
                    className="w-5 h-5 rounded-full text-[9px] font-bold text-white flex items-center justify-center"
                  >
                    {c.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="font-semibold text-slate-800">{c.name}</span>
                  <span className="text-slate-400 text-[10px] ml-auto truncate">{c.email}</span>
                </button>
              ))}
            </div>
          )}

          {selectedObj && (
            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={attachToSelected}
                onChange={(e) => setAttachToSelected(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span className="truncate">
                Attach to selected {selectedObj.type}
              </span>
            </label>
          )}

          <div className="flex gap-1.5">
            <textarea
              rows={2}
              value={body}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Add comment… type @ to mention"
              className="flex-1 px-2.5 py-1.5 text-xs rounded-xl bg-white border border-slate-300 outline-none focus:border-indigo-500 resize-none select-text-allowed"
            />
            <button
              type="submit"
              disabled={!body.trim()}
              className="self-end p-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      ) : (
        <div className="p-3 border-t border-slate-200 bg-slate-50 text-[11px] text-slate-500 text-center">
          Viewer role is read-only. Ask the owner for Commenter access.
        </div>
      )}
    </div>
  );
};
