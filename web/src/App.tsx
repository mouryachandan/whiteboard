import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  getRoleCapabilities,
  getObjectBounds,
  type AIJobDTO,
  type BoardDTO,
  type BoardObject,
  type BoardVersionDTO,
  type CollaboratorDTO,
  type CommentThreadDTO,
  type NotificationDTO,
  type Role,
  type WorkspaceDTO,
} from '@mirro/shared';
import { api } from './lib/api';
import { fitObjectsInView, zoomAtPoint, type Camera } from './lib/viewport';
import { YjsBoardSession, type PeerState, type SyncStatus } from './lib/yjsClient';
import { useAuth } from './state/AuthContext';
import { useToast } from './state/ToastContext';
import { AuthScreen } from './components/auth/AuthScreen';
import { TopBar } from './components/layout/TopBar';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { RightSidebar, type RightTab } from './components/layout/RightSidebar';
import { WhiteboardCanvas, type CanvasTool } from './components/canvas/WhiteboardCanvas';
import { CanvasToolbar } from './components/canvas/CanvasToolbar';
import { SelectionInspector } from './components/canvas/SelectionInspector';
import { Minimap } from './components/canvas/Minimap';
import { CommentsPanel } from './components/comments/CommentsPanel';
import { AIFacilitatorPanel } from './components/ai/AIFacilitatorPanel';
import { VersionHistoryPanel } from './components/history/VersionHistoryPanel';
import { ShareModal } from './components/modals/ShareModal';
import { LayoutGrid, Plus } from 'lucide-react';

export default function App() {
  const { user, token, loading, logout } = useAuth();
  const { notify } = useToast();

  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([]);
  const [boards, setBoards] = useState<BoardDTO[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeBoard, setActiveBoard] = useState<BoardDTO | null>(null);
  const [effectiveRole, setEffectiveRole] = useState<Role | null>(null);

  // Canvas & Yjs state
  const sessionRef = useRef<YjsBoardSession | null>(null);
  const [objects, setObjects] = useState<BoardObject[]>([]);
  const [peers, setPeers] = useState<PeerState[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('connecting');
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [tool, setTool] = useState<CanvasTool>('select');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingObjectId, setEditingObjectId] = useState<string | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 100, y: 80, zoom: 1 });
  const [viewport, setViewport] = useState({ width: 1000, height: 700 });
  const hasAutoFittedRef = useRef<string | null>(null);

  // Sidebar & collaboration state (auto-collapsed on mobile/tablet so canvas stays usable)
  const [leftOpen, setLeftOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false,
  );
  const [rightTab, setRightTab] = useState<RightTab>('ai');
  const [showShare, setShowShare] = useState(false);
  const [comments, setComments] = useState<CommentThreadDTO[]>([]);
  const [collaborators, setCollaborators] = useState<CollaboratorDTO[]>([]);
  const [versions, setVersions] = useState<BoardVersionDTO[]>([]);
  const [aiJobs, setAiJobs] = useState<AIJobDTO[]>([]);
  const [aiRunning, setAiRunning] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const capabilities = useMemo(() => getRoleCapabilities(effectiveRole), [effectiveRole]);
  const objectsById = useMemo(() => {
    const map = new Map<string, BoardObject>();
    for (const o of objects) map.set(o.id, o);
    return map;
  }, [objects]);

  const commentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      if (!c.resolved && c.objectId) {
        map.set(c.objectId, (map.get(c.objectId) ?? 0) + 1);
      }
    }
    return map;
  }, [comments]);

  const loadNotifications = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.notifications.list();
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // Non-blocking
    }
  }, [token]);

  const loadWorkspacesAndBoards = useCallback(
    async (preferredBoardId?: string) => {
      if (!token) return;
      try {
        const wsRes = await api.workspaces.list();
        setWorkspaces(wsRes.workspaces);
        const wsId =
          activeWorkspaceId && wsRes.workspaces.some((w) => w.id === activeWorkspaceId)
            ? activeWorkspaceId
            : wsRes.workspaces[0]?.id ?? null;
        setActiveWorkspaceId(wsId);

        const bRes = await api.boards.list(wsId ?? undefined);
        setBoards(bRes.boards);

        if (preferredBoardId) {
          const allRes = await api.boards.list();
          const target = allRes.boards.find((b) => b.id === preferredBoardId);
          if (target) {
            setActiveWorkspaceId(target.workspaceId);
            setActiveBoard(target);
            setEffectiveRole(target.role);
            setBoards(allRes.boards.filter((b) => b.workspaceId === target.workspaceId));
            return;
          }
        }
        if (!activeBoard && bRes.boards.length > 0) {
          setActiveBoard(bRes.boards[0]);
          setEffectiveRole(bRes.boards[0].role);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load workspaces', 'error');
      }
    },
    [token, activeWorkspaceId, activeBoard, notify],
  );

  // Handle share link (?join=<token>) once authenticated
  useEffect(() => {
    if (!user || !token) return;
    const params = new URLSearchParams(window.location.search);
    const joinToken = params.get('join');
    if (joinToken) {
      api.boards
        .joinByToken(joinToken)
        .then((res) => {
          window.history.replaceState({}, '', window.location.pathname);
          notify(`Joined board as ${res.role}!`, 'success');
          return loadWorkspacesAndBoards(res.boardId);
        })
        .catch((err) => {
          notify(err instanceof Error ? err.message : 'Invalid share link', 'error');
          void loadWorkspacesAndBoards();
        });
    } else {
      void loadWorkspacesAndBoards();
    }
    void loadNotifications();
  }, [user?.id, token]);

  // Poll notifications periodically for live @mentions & AI completion badges
  useEffect(() => {
    if (!user || !token) return;
    const id = window.setInterval(() => void loadNotifications(), 15_000);
    return () => clearInterval(id);
  }, [user?.id, token, loadNotifications]);

  // Connect Yjs CRDT session when activeBoard changes
  useEffect(() => {
    if (!activeBoard || !token || !user) {
      sessionRef.current?.destroy();
      sessionRef.current = null;
      setObjects([]);
      setPeers([]);
      return;
    }

    hasAutoFittedRef.current = null;
    setSelectedIds([]);
    setEditingObjectId(null);
    setEffectiveRole(activeBoard.role);

    const session = new YjsBoardSession(activeBoard.id, token, user, activeBoard.role, {
      onObjectsChange: (objs) => {
        setObjects(objs);
        if (hasAutoFittedRef.current !== activeBoard.id && objs.length > 0) {
          hasAutoFittedRef.current = activeBoard.id;
          setCamera(fitObjectsInView(objs, viewport.width, viewport.height));
        }
      },
      onStatusChange: setSyncStatus,
      onPeersChange: setPeers,
      onRoleChange: (nextRole) => {
        setEffectiveRole(nextRole);
        notify(`Your role on this board is now ${nextRole}`, 'info');
      },
      onUndoStateChange: (u, r) => {
        setCanUndo(u);
        setCanRedo(r);
      },
      onError: (msg) => notify(msg, 'error'),
    });
    sessionRef.current = session;

    // Fetch board metadata panels in parallel
    void Promise.all([
      api.comments.list(activeBoard.id).then((r) => setComments(r.comments)).catch(() => {}),
      api.boards.collaborators(activeBoard.id).then((r) => setCollaborators(r.collaborators)).catch(() => {}),
      api.versions.list(activeBoard.id).then((r) => setVersions(r.versions)).catch(() => {}),
      api.ai.listJobs(activeBoard.id).then((r) => setAiJobs(r.jobs)).catch(() => {}),
    ]);

    return () => {
      session.destroy();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [activeBoard?.id, token, user?.id]);

  // Keep collaborator awareness synced with local selection
  useEffect(() => {
    sessionRef.current?.updateSelection(selectedIds, editingObjectId);
  }, [selectedIds, editingObjectId]);

  const pollAIJob = useCallback(
    async (boardId: string, jobId: string) => {
      setAiRunning(true);
      try {
        for (let i = 0; i < 45; i++) {
          await new Promise((r) => setTimeout(r, 900));
          const { job } = await api.ai.getJob(boardId, jobId);
          setAiJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
          if (job.status === 'completed') {
            notify(
              job.type === 'cluster'
                ? 'Sticky notes clustered onto the canvas!'
                : job.type === 'diagram'
                  ? 'Diagram generated and added to the canvas!'
                  : 'Board summary & action items ready!',
              'success',
            );
            void api.versions.list(boardId).then((r) => setVersions(r.versions)).catch(() => {});
            void loadNotifications();
            return;
          }
          if (job.status === 'failed') {
            notify(job.error ?? 'AI job failed', 'error');
            return;
          }
        }
        notify('AI job is still running in the background.', 'info');
      } finally {
        setAiRunning(false);
      }
    },
    [notify, loadNotifications],
  );

  const handleRunCluster = async (noteIds: string[]) => {
    if (!activeBoard) return;
    try {
      const { job } = await api.ai.cluster(activeBoard.id, noteIds);
      setAiJobs((prev) => [job, ...prev]);
      notify('AI clustering queued…', 'info');
      await pollAIJob(activeBoard.id, job.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Clustering failed', 'error');
    }
  };

  const handleRunDiagram = async (prompt: string) => {
    if (!activeBoard) return;
    try {
      // Place diagram neatly to the right of existing objects if any
      let originX = 120;
      let originY = 120;
      if (objects.length > 0) {
        const maxX = Math.max(...objects.map((o) => getObjectBounds(o).maxX));
        originX = Math.round(maxX + 120);
      }
      const { job } = await api.ai.diagram(activeBoard.id, prompt, originX, originY);
      setAiJobs((prev) => [job, ...prev]);
      notify('AI diagram queued…', 'info');
      await pollAIJob(activeBoard.id, job.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Diagram generation failed', 'error');
    }
  };

  const handleRunSummary = async (focus?: string) => {
    if (!activeBoard) return;
    try {
      const { job } = await api.ai.summary(activeBoard.id, focus);
      setAiJobs((prev) => [job, ...prev]);
      notify('Analyzing board…', 'info');
      await pollAIJob(activeBoard.id, job.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Summary failed', 'error');
    }
  };

  const handleFocusObject = (objectId: string) => {
    const obj = objectsById.get(objectId);
    if (!obj) return;
    const b = getObjectBounds(obj);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    setCamera((prev) => ({
      ...prev,
      x: viewport.width / 2 - cx * prev.zoom,
      y: viewport.height / 2 - cy * prev.zoom,
    }));
    setSelectedIds([objectId]);
  };

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        Loading Mirro…
      </div>
    );
  }

  if (!user || !token) {
    return <AuthScreen onSuccess={(id) => void loadWorkspacesAndBoards(id)} />;
  }

  const selectedObjects = objects.filter((o) => selectedIds.includes(o.id));
  const openCommentCount = comments.filter((c) => !c.resolved).length;

  return (
    <div className="h-screen h-[100dvh] w-screen flex flex-col bg-slate-50 overflow-hidden">
      <TopBar
        user={user}
        board={activeBoard}
        role={effectiveRole}
        syncStatus={syncStatus}
        peers={peers}
        canUndo={canUndo}
        canRedo={canRedo}
        canEdit={capabilities.canEditObjects}
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        notifications={notifications}
        unreadCount={unreadCount}
        onToggleLeft={() => {
          setLeftOpen((v) => {
            const next = !v;
            if (next && window.innerWidth < 1024) setRightOpen(false);
            return next;
          });
        }}
        onToggleRight={() => {
          setRightOpen((v) => {
            const next = !v;
            if (next && window.innerWidth < 1024) setLeftOpen(false);
            return next;
          });
        }}
        onOpenAI={() => {
          if (window.innerWidth < 1024) setLeftOpen(false);
          setRightOpen(true);
          setRightTab('ai');
        }}
        onRenameBoard={async (name) => {
          if (!activeBoard) return;
          try {
            const { board } = await api.boards.update(activeBoard.id, { name });
            setActiveBoard(board);
            setBoards((prev) => prev.map((b) => (b.id === board.id ? board : b)));
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Rename failed', 'error');
          }
        }}
        onUndo={() => sessionRef.current?.undo()}
        onRedo={() => sessionRef.current?.redo()}
        onOpenShare={() => setShowShare(true)}
        onMarkRead={async (id) => {
          await api.notifications.markRead(id);
          setNotifications((prev) =>
            prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)),
          );
          setUnreadCount((c) => Math.max(0, c - 1));
        }}
        onMarkAllRead={async () => {
          await api.notifications.markAllRead();
          setNotifications((prev) =>
            prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })),
          );
          setUnreadCount(0);
        }}
        onSelectNotification={(n) => {
          if (n.boardId && n.boardId !== activeBoard?.id) {
            void loadWorkspacesAndBoards(n.boardId);
          }
          if (n.objectId) {
            setRightOpen(true);
            setRightTab('comments');
            handleFocusObject(n.objectId);
          } else if (n.type === 'ai_complete') {
            setRightOpen(true);
            setRightTab('ai');
          }
        }}
        onLogout={logout}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile/tablet backdrop when a drawer is open */}
        {(leftOpen || (rightOpen && activeBoard)) && (
          <div
            onClick={() => {
              setLeftOpen(false);
              setRightOpen(false);
            }}
            className="lg:hidden fixed inset-x-0 bottom-0 top-14 bg-slate-900/25 backdrop-blur-[1px] z-30"
          />
        )}

        {leftOpen && (
          <div className="fixed left-0 top-14 bottom-0 z-40 lg:static lg:z-auto lg:h-full shadow-float lg:shadow-none">
            <LeftSidebar
              workspaces={workspaces}
              boards={boards}
              activeWorkspaceId={activeWorkspaceId}
              activeBoardId={activeBoard?.id ?? null}
              onCloseMobile={() => setLeftOpen(false)}
              onSelectWorkspace={async (wsId) => {
                setActiveWorkspaceId(wsId);
                const res = await api.boards.list(wsId);
                setBoards(res.boards);
                if (res.boards.length > 0 && !res.boards.some((b) => b.id === activeBoard?.id)) {
                  setActiveBoard(res.boards[0]);
                }
              }}
              onSelectBoard={(b) => {
                setActiveBoard(b);
                if (window.innerWidth < 1024) setLeftOpen(false);
              }}
              onCreateWorkspace={async (name) => {
                const { workspace } = await api.workspaces.create({ name });
                setWorkspaces((prev) => [workspace, ...prev]);
                setActiveWorkspaceId(workspace.id);
                setBoards([]);
                notify(`Created workspace "${name}"`, 'success');
              }}
              onDeleteWorkspace={async (wsId) => {
                await api.workspaces.remove(wsId);
                const next = workspaces.filter((w) => w.id !== wsId);
                setWorkspaces(next);
                const fallback = next[0]?.id ?? null;
                setActiveWorkspaceId(fallback);
                if (fallback) {
                  const res = await api.boards.list(fallback);
                  setBoards(res.boards);
                  setActiveBoard(res.boards[0] ?? null);
                } else {
                  setBoards([]);
                  setActiveBoard(null);
                }
              }}
              onCreateBoard={async (workspaceId, name, template) => {
                const { board } = await api.boards.create({ workspaceId, name, template });
                setBoards((prev) => [board, ...prev]);
                setActiveBoard(board);
                if (window.innerWidth < 1024) setLeftOpen(false);
                notify(`Created board "${name}"`, 'success');
              }}
              onDeleteBoard={async (boardId) => {
                await api.boards.remove(boardId);
                const next = boards.filter((b) => b.id !== boardId);
                setBoards(next);
                if (activeBoard?.id === boardId) {
                  setActiveBoard(next[0] ?? null);
                }
              }}
            />
          </div>
        )}

        {/* Main Canvas Area */}
        <main className="flex-1 relative min-w-0 h-full overflow-hidden">
          {activeBoard ? (
            <>
              <WhiteboardCanvas
                objects={objects}
                peers={peers}
                tool={tool}
                setTool={setTool}
                selectedIds={selectedIds}
                setSelectedIds={setSelectedIds}
                camera={camera}
                setCamera={setCamera}
                canEdit={capabilities.canEditObjects}
                userId={user.id}
                userName={user.name}
                commentCounts={commentCounts}
                onUpsert={(obj) => sessionRef.current?.upsert(obj)}
                onPatch={(id, changes) => sessionRef.current?.patch(id, changes)}
                onBatchPatch={(updates) => sessionRef.current?.batchPatch(updates)}
                onRemove={(ids) => sessionRef.current?.remove(ids)}
                onCursorMove={(wx, wy, visible) => sessionRef.current?.updateCursor(wx, wy, visible)}
                onUndo={() => sessionRef.current?.undo()}
                onRedo={() => sessionRef.current?.redo()}
                onViewportResize={(w, h) => setViewport({ width: w, height: h })}
                editingObjectId={editingObjectId}
                setEditingObjectId={setEditingObjectId}
              />

              <CanvasToolbar tool={tool} setTool={setTool} canEdit={capabilities.canEditObjects} />

              <SelectionInspector
                selected={selectedObjects}
                canEdit={capabilities.canEditObjects}
                canComment={capabilities.canComment}
                onPatchMany={(changes) => {
                  sessionRef.current?.batchPatch(selectedIds.map((id) => ({ id, changes })));
                }}
                onDelete={() => {
                  sessionRef.current?.remove(selectedIds);
                  setSelectedIds([]);
                }}
                onDuplicate={() => {
                  const now = Date.now();
                  const newIds: string[] = [];
                  const created: BoardObject[] = [];
                  for (const o of selectedObjects) {
                    if (o.type === 'connector') continue;
                    const id = `${o.type}_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
                    created.push({
                      ...o,
                      id,
                      x: o.x + 28,
                      y: o.y + 28,
                      createdBy: user.id,
                      updatedBy: user.id,
                      createdAt: now,
                      updatedAt: now,
                    });
                    newIds.push(id);
                  }
                  sessionRef.current?.batchUpsert(created);
                  if (newIds.length) setSelectedIds(newIds);
                }}
                onReorder={(pos) => sessionRef.current?.reorder(selectedIds, pos)}
                onComment={() => {
                  setRightOpen(true);
                  setRightTab('comments');
                }}
                onClusterSelected={() => {
                  setRightOpen(true);
                  setRightTab('ai');
                  void handleRunCluster(selectedIds);
                }}
              />

              <Minimap
                objects={objects}
                camera={camera}
                viewport={viewport}
                onZoomChange={(nextZoom) =>
                  setCamera((prev) => zoomAtPoint(prev, viewport.width / 2, viewport.height / 2, nextZoom))
                }
                onFit={() => setCamera(fitObjectsInView(objects, viewport.width, viewport.height))}
              />
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6">
              <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4">
                <LayoutGrid className="w-7 h-7" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Select or create a board</h2>
              <p className="text-sm text-slate-500 mt-1 max-w-sm">
                Pick a board from the sidebar or start a fresh collaborative brainstorm canvas.
              </p>
              {activeWorkspaceId && (
                <button
                  type="button"
                  onClick={async () => {
                    const { board } = await api.boards.create({
                      workspaceId: activeWorkspaceId,
                      name: 'New Brainstorm',
                      template: 'brainstorm',
                    });
                    setBoards((prev) => [board, ...prev]);
                    setActiveBoard(board);
                  }}
                  className="mt-5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  Create First Board
                </button>
              )}
            </div>
          )}
        </main>

        {rightOpen && activeBoard && (
          <div className="fixed right-0 top-14 bottom-0 z-40 lg:static lg:z-auto lg:h-full shadow-float lg:shadow-none">
            <RightSidebar
              activeTab={rightTab}
              onChangeTab={setRightTab}
              openCommentCount={openCommentCount}
              onCloseMobile={() => setRightOpen(false)}
            >
            {rightTab === 'ai' && (
              <AIFacilitatorPanel
                objects={objects}
                selectedIds={selectedIds}
                jobs={aiJobs}
                canEdit={capabilities.canEditObjects}
                running={aiRunning}
                onRunCluster={handleRunCluster}
                onRunDiagram={handleRunDiagram}
                onRunSummary={handleRunSummary}
              />
            )}
            {rightTab === 'comments' && (
              <CommentsPanel
                comments={comments}
                collaborators={collaborators}
                selectedObjectId={selectedIds.length === 1 ? selectedIds[0] : null}
                objectsById={objectsById}
                canComment={capabilities.canComment}
                currentUserId={user.id}
                isOwner={effectiveRole === 'owner'}
                onCreateComment={async (body, objectId) => {
                  const { comment } = await api.comments.create(activeBoard.id, { body, objectId });
                  setComments((prev) => [comment, ...prev]);
                  notify('Comment added', 'success');
                }}
                onReply={async (commentId, body) => {
                  const { reply } = await api.comments.reply(activeBoard.id, commentId, body);
                  setComments((prev) =>
                    prev.map((c) =>
                      c.id === commentId ? { ...c, replies: [...c.replies, reply] } : c,
                    ),
                  );
                }}
                onToggleResolved={async (commentId, resolved) => {
                  await api.comments.setResolved(activeBoard.id, commentId, resolved);
                  setComments((prev) =>
                    prev.map((c) => (c.id === commentId ? { ...c, resolved } : c)),
                  );
                }}
                onDelete={async (commentId) => {
                  await api.comments.remove(activeBoard.id, commentId);
                  setComments((prev) => prev.filter((c) => c.id !== commentId));
                }}
                onFocusObject={handleFocusObject}
              />
            )}
            {rightTab === 'history' && (
              <VersionHistoryPanel
                versions={versions}
                canEdit={capabilities.canRestoreVersion}
                onCreateSnapshot={async (label) => {
                  const { version } = await api.versions.create(activeBoard.id, label);
                  setVersions((prev) => [version, ...prev]);
                  notify(`Saved snapshot v${version.versionNumber}`, 'success');
                }}
                onRestoreVersion={async (versionId) => {
                  const res = await api.versions.restore(activeBoard.id, versionId);
                  setVersions((prev) => [res.version, ...prev]);
                  notify(
                    `Restored board (${res.restoredObjectCount} objects synced live)`,
                    'success',
                  );
                }}
              />
            )}
            </RightSidebar>
          </div>
        )}
      </div>

      {showShare && activeBoard && (
        <ShareModal
          board={activeBoard}
          isOwner={effectiveRole === 'owner'}
          onClose={() => {
            setShowShare(false);
            void api.boards
              .collaborators(activeBoard.id)
              .then((r) => setCollaborators(r.collaborators))
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
