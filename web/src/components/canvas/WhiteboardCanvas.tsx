import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  STICKY_COLORS,
  getConnectorEndpoints,
  getObjectBounds,
  type BoardObject,
  type ConnectorObject,
  type ObjectType,
} from '@mirro/shared';
import {
  screenToWorld,
  worldToScreen,
  zoomAtPoint,
  getViewportWorldBounds,
  type Camera,
} from '../../lib/viewport';
import type { PeerState } from '../../lib/yjsClient';
import {
  drawGrid,
  drawBoardObject,
  drawSelectionOverlay,
  drawPeerSelections,
  drawPeerCursors,
  getResizeHandles,
  type HandleName,
} from './renderer';

export type CanvasTool =
  | 'select'
  | 'pan'
  | 'sticky'
  | 'rectangle'
  | 'ellipse'
  | 'text'
  | 'connector'
  | 'frame';

interface WhiteboardCanvasProps {
  objects: BoardObject[];
  peers: PeerState[];
  tool: CanvasTool;
  setTool: (tool: CanvasTool) => void;
  selectedIds: string[];
  setSelectedIds: (ids: string[]) => void;
  camera: Camera;
  setCamera: React.Dispatch<React.SetStateAction<Camera>>;
  canEdit: boolean;
  userId: string;
  userName: string;
  commentCounts: Map<string, number>;
  onUpsert: (obj: BoardObject) => void;
  onPatch: (id: string, changes: Partial<BoardObject> & Record<string, unknown>) => void;
  onBatchPatch: (
    updates: Array<{ id: string; changes: Partial<BoardObject> & Record<string, unknown> }>,
  ) => void;
  onRemove: (ids: string[]) => void;
  onCursorMove: (wx: number, wy: number, visible?: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  onViewportResize?: (w: number, h: number) => void;
  onAddCommentPin?: (wx: number, wy: number) => void;
  editingObjectId: string | null;
  setEditingObjectId: (id: string | null) => void;
}

type InteractionState =
  | { kind: 'idle' }
  | { kind: 'pan'; startSX: number; startSY: number; origX: number; origY: number }
  | { kind: 'marquee'; startWX: number; startWY: number; curWX: number; curWY: number }
  | {
      kind: 'drag';
      startWX: number;
      startWY: number;
      origins: Map<string, { x: number; y: number }>;
    }
  | {
      kind: 'resize';
      handle: HandleName;
      id: string;
      startWX: number;
      startWY: number;
      orig: { x: number; y: number; width: number; height: number };
    }
  | {
      kind: 'connect';
      startObjectId: string | null;
      startX: number;
      startY: number;
      curX: number;
      curY: number;
    };

function makeId(prefix = 'obj'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  objects,
  peers,
  tool,
  setTool,
  selectedIds,
  setSelectedIds,
  camera,
  setCamera,
  canEdit,
  userId,
  userName,
  commentCounts,
  onUpsert,
  onPatch,
  onBatchPatch,
  onRemove,
  onCursorMove,
  onUndo,
  onRedo,
  onViewportResize,
  editingObjectId,
  setEditingObjectId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const interactionRef = useRef<InteractionState>({ kind: 'idle' });
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [tempConnector, setTempConnector] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [cursorStyle, setCursorStyle] = useState('default');
  const [size, setSize] = useState({ width: 1200, height: 800 });

  const objectsById = useMemo(() => {
    const map = new Map<string, BoardObject>();
    for (const o of objects) map.set(o.id, o);
    return map;
  }, [objects]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const editingObject = editingObjectId ? objectsById.get(editingObjectId) ?? null : null;

  useEffect(() => {
    if (editingObject) {
      setEditValue(editingObject.type === 'frame' ? editingObject.title : editingObject.text);
    }
  }, [editingObject?.id]);

  // Observe container resize for sharp DPR canvas
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.max(100, Math.round(rect.width));
      const h = Math.max(100, Math.round(rect.height));
      setSize({ width: w, height: h });
      onViewportResize?.(w, h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [onViewportResize]);

  // Main render loop (viewport culled for smooth 60fps @ 2,000+ objects)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size.width * dpr || canvas.height !== size.height * dpr) {
      canvas.width = size.width * dpr;
      canvas.height = size.height * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGrid(ctx, camera, size.width, size.height);

    const viewBounds = getViewportWorldBounds(camera, size.width, size.height, 100);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // 1. Frames first, then shapes/stickies/text, then connectors on top
    for (const obj of objects) {
      if (obj.type === 'connector') continue;
      if (obj.type !== 'frame') continue;
      const b = getObjectBounds(obj);
      if (
        b.maxX < viewBounds.minX ||
        b.minX > viewBounds.maxX ||
        b.maxY < viewBounds.minY ||
        b.minY > viewBounds.maxY
      ) {
        continue;
      }
      drawBoardObject(ctx, obj, objectsById, camera.zoom, commentCounts.get(obj.id) ?? 0, obj.id === editingObjectId);
    }

    for (const obj of objects) {
      if (obj.type === 'frame' || obj.type === 'connector') continue;
      const b = getObjectBounds(obj);
      if (
        b.maxX < viewBounds.minX ||
        b.minX > viewBounds.maxX ||
        b.maxY < viewBounds.minY ||
        b.minY > viewBounds.maxY
      ) {
        continue;
      }
      drawBoardObject(ctx, obj, objectsById, camera.zoom, commentCounts.get(obj.id) ?? 0, obj.id === editingObjectId);
    }

    for (const obj of objects) {
      if (obj.type !== 'connector') continue;
      const pts = getConnectorEndpoints(obj, objectsById);
      const minX = Math.min(pts.startX, pts.endX) - 20;
      const maxX = Math.max(pts.startX, pts.endX) + 20;
      const minY = Math.min(pts.startY, pts.endY) - 20;
      const maxY = Math.max(pts.startY, pts.endY) + 20;
      if (
        maxX < viewBounds.minX ||
        minX > viewBounds.maxX ||
        maxY < viewBounds.minY ||
        minY > viewBounds.maxY
      ) {
        continue;
      }
      drawBoardObject(ctx, obj, objectsById, camera.zoom, 0, false);
    }

    // Peer selection outlines
    drawPeerSelections(ctx, peers, objectsById, camera.zoom);

    // Local selection box + handles
    const selectedObjects = objects.filter((o) => selectedSet.has(o.id));
    drawSelectionOverlay(ctx, selectedObjects, camera.zoom, canEdit && !editingObjectId);

    // Temp connector line while dragging to connect
    if (tempConnector) {
      ctx.save();
      ctx.strokeStyle = '#4F46E5';
      ctx.lineWidth = 2 / camera.zoom;
      ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
      ctx.beginPath();
      ctx.moveTo(tempConnector.startX, tempConnector.startY);
      ctx.lineTo(tempConnector.endX, tempConnector.endY);
      ctx.stroke();
      ctx.restore();
    }

    // Marquee drag-selection box
    if (marquee) {
      ctx.save();
      ctx.fillStyle = 'rgba(79, 70, 229, 0.08)';
      ctx.strokeStyle = '#4F46E5';
      ctx.lineWidth = 1.2 / camera.zoom;
      ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.strokeRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.restore();
    }

    ctx.restore();

    // Live collaborator cursors in screen space (crisp size regardless of zoom)
    drawPeerCursors(ctx, peers, camera);
  }, [objects, objectsById, peers, camera, size, selectedSet, marquee, tempConnector, canEdit, commentCounts, editingObjectId]);

  const hitTestObject = useCallback(
    (wx: number, wy: number): BoardObject | null => {
      // Search top-to-bottom: non-frames first, then connectors, then frames
      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (o.type === 'frame' || o.type === 'connector') continue;
        if (wx >= o.x && wx <= o.x + o.width && wy >= o.y && wy <= o.y + o.height) {
          return o;
        }
      }
      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (o.type !== 'connector') continue;
        const pts = getConnectorEndpoints(o, objectsById);
        if (pointToSegmentDist(wx, wy, pts.startX, pts.startY, pts.endX, pts.endY) <= 10 / camera.zoom) {
          return o;
        }
      }
      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (o.type !== 'frame') continue;
        // Hit frame header bar or border cleanly
        if (wx >= o.x && wx <= o.x + o.width && wy >= o.y - 26 && wy <= o.y + o.height) {
          return o;
        }
      }
      return null;
    },
    [objects, objectsById, camera.zoom],
  );

  const hitTestHandle = useCallback(
    (wx: number, wy: number): { handle: HandleName; obj: BoardObject } | null => {
      if (!canEdit || selectedIds.length !== 1) return null;
      const obj = objectsById.get(selectedIds[0]);
      if (!obj || obj.type === 'connector' || obj.locked) return null;
      const tol = 9 / camera.zoom;
      for (const h of getResizeHandles(obj)) {
        if (Math.abs(wx - h.x) <= tol && Math.abs(wy - h.y) <= tol) {
          return { handle: h.name, obj };
        }
      }
      return null;
    },
    [canEdit, selectedIds, objectsById, camera.zoom],
  );

  const hitTestConnectorAnchor = useCallback(
    (wx: number, wy: number): { obj: BoardObject; x: number; y: number } | null => {
      if (!canEdit || selectedIds.length !== 1) return null;
      const obj = objectsById.get(selectedIds[0]);
      if (!obj || obj.type === 'connector' || obj.locked) return null;
      const inv = 1 / camera.zoom;
      const anchors = [
        { x: obj.x + obj.width / 2, y: obj.y - 14 * inv },
        { x: obj.x + obj.width + 14 * inv, y: obj.y + obj.height / 2 },
        { x: obj.x + obj.width / 2, y: obj.y + obj.height + 14 * inv },
        { x: obj.x - 14 * inv, y: obj.y + obj.height / 2 },
      ];
      for (const a of anchors) {
        if (Math.hypot(wx - a.x, wy - a.y) <= 10 * inv) {
          return { obj, x: a.x, y: a.y };
        }
      }
      return null;
    },
    [canEdit, selectedIds, objectsById, camera.zoom],
  );

  const createObjectAt = useCallback(
    (type: ObjectType, wx: number, wy: number) => {
      if (!canEdit) return;
      const now = Date.now();
      const id = makeId(type);
      let obj: BoardObject;

      if (type === 'sticky') {
        const color = STICKY_COLORS[Math.floor(Math.random() * 5)];
        obj = {
          id,
          type: 'sticky',
          x: Math.round(wx - 105),
          y: Math.round(wy - 82),
          width: 210,
          height: 165,
          fill: color,
          stroke: 'rgba(15,23,42,0.08)',
          strokeWidth: 1,
          text: '',
          textColor: '#1E293B',
          fontSize: 14,
          authorName: userName,
          createdBy: userId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        };
      } else if (type === 'rectangle') {
        obj = {
          id,
          type: 'rectangle',
          x: Math.round(wx - 95),
          y: Math.round(wy - 48),
          width: 190,
          height: 96,
          fill: '#FFFFFF',
          stroke: '#334155',
          strokeWidth: 1.8,
          borderRadius: 10,
          text: '',
          textColor: '#0F172A',
          fontSize: 14,
          textAlign: 'center',
          createdBy: userId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        };
      } else if (type === 'ellipse') {
        obj = {
          id,
          type: 'ellipse',
          x: Math.round(wx - 75),
          y: Math.round(wy - 55),
          width: 150,
          height: 110,
          fill: '#EEF2FF',
          stroke: '#4F46E5',
          strokeWidth: 1.8,
          text: '',
          textColor: '#1E1B4B',
          fontSize: 14,
          textAlign: 'center',
          createdBy: userId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        };
      } else if (type === 'text') {
        obj = {
          id,
          type: 'text',
          x: Math.round(wx - 80),
          y: Math.round(wy - 20),
          width: 220,
          height: 44,
          fill: 'transparent',
          stroke: 'transparent',
          strokeWidth: 0,
          text: '',
          textColor: '#0F172A',
          fontSize: 18,
          fontWeight: 'medium',
          createdBy: userId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        };
      } else if (type === 'frame') {
        obj = {
          id,
          type: 'frame',
          title: 'Untitled Frame',
          x: Math.round(wx - 220),
          y: Math.round(wy - 160),
          width: 440,
          height: 320,
          fill: '#F8FAFC',
          stroke: '#CBD5E1',
          strokeWidth: 1.5,
          text: '',
          createdBy: userId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        };
      } else {
        return;
      }

      onUpsert(obj);
      setSelectedIds([obj.id]);
      setTool('select');
      setEditingObjectId(obj.id);
    },
    [canEdit, userId, userName, onUpsert, setSelectedIds, setTool, setEditingObjectId],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (inInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        onRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(objects.map((o) => o.id));
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && canEdit && selectedIds.length > 0) {
        e.preventDefault();
        const now = Date.now();
        const newIds: string[] = [];
        for (const id of selectedIds) {
          const src = objectsById.get(id);
          if (!src || src.type === 'connector') continue;
          const dupId = makeId(src.type);
          onUpsert({
            ...src,
            id: dupId,
            x: src.x + 28,
            y: src.y + 28,
            createdBy: userId,
            updatedBy: userId,
            createdAt: now,
            updatedAt: now,
          });
          newIds.push(dupId);
        }
        if (newIds.length > 0) setSelectedIds(newIds);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && canEdit && selectedIds.length > 0) {
        e.preventDefault();
        onRemove(selectedIds);
        setSelectedIds([]);
        return;
      }
      if (e.key === 'Escape') {
        setSelectedIds([]);
        setTool('select');
        setEditingObjectId(null);
        return;
      }
      if (e.key === 'Enter' && canEdit && selectedIds.length === 1) {
        setEditingObjectId(selectedIds[0]);
        return;
      }

      if (mod) return;
      switch (e.key.toLowerCase()) {
        case 'v': setTool('select'); break;
        case 'h': setTool('pan'); break;
        case 's': if (canEdit) setTool('sticky'); break;
        case 'r': if (canEdit) setTool('rectangle'); break;
        case 'o': if (canEdit) setTool('ellipse'); break;
        case 't': if (canEdit) setTool('text'); break;
        case 'a': if (canEdit) setTool('connector'); break;
        case 'f': if (canEdit) setTool('frame'); break;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [canEdit, objects, objectsById, selectedIds, userId, onUndo, onRedo, onRemove, onUpsert, setSelectedIds, setTool, setEditingObjectId]);

  const commitInlineEdit = useCallback(() => {
    if (!editingObject) return;
    if (editingObject.type === 'frame') {
      onPatch(editingObject.id, { title: editValue.trim() || 'Frame' });
    } else {
      onPatch(editingObject.id, { text: editValue });
    }
    setEditingObjectId(null);
  }, [editingObject, editValue, onPatch, setEditingObjectId]);

  const getLocalPointer = (e: React.PointerEvent | React.WheelEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (editingObjectId) commitInlineEdit();
    const { sx, sy } = getLocalPointer(e);
    const { x: wx, y: wy } = screenToWorld(sx, sy, camera);
    e.currentTarget.setPointerCapture(e.pointerId);

    // Middle click, Space+drag, or Pan tool
    if (e.button === 1 || tool === 'pan' || spacePressed) {
      interactionRef.current = {
        kind: 'pan',
        startSX: sx,
        startSY: sy,
        origX: camera.x,
        origY: camera.y,
      };
      setCursorStyle('grabbing');
      return;
    }

    if (e.button !== 0) return;

    // Shape/sticky/text/frame placement tool
    if (
      canEdit &&
      (tool === 'sticky' || tool === 'rectangle' || tool === 'ellipse' || tool === 'text' || tool === 'frame')
    ) {
      createObjectAt(tool, wx, wy);
      return;
    }

    // Connector drawing tool
    if (canEdit && tool === 'connector') {
      const hit = hitTestObject(wx, wy);
      const startObj = hit && hit.type !== 'connector' && hit.type !== 'frame' ? hit : null;
      interactionRef.current = {
        kind: 'connect',
        startObjectId: startObj?.id ?? null,
        startX: startObj ? startObj.x + startObj.width / 2 : wx,
        startY: startObj ? startObj.y + startObj.height / 2 : wy,
        curX: wx,
        curY: wy,
      };
      return;
    }

    // Check resize handle or drag-to-connect anchor
    const anchorHit = hitTestConnectorAnchor(wx, wy);
    if (anchorHit) {
      interactionRef.current = {
        kind: 'connect',
        startObjectId: anchorHit.obj.id,
        startX: anchorHit.x,
        startY: anchorHit.y,
        curX: wx,
        curY: wy,
      };
      return;
    }

    const handleHit = hitTestHandle(wx, wy);
    if (handleHit) {
      const o = handleHit.obj;
      interactionRef.current = {
        kind: 'resize',
        handle: handleHit.handle,
        id: o.id,
        startWX: wx,
        startWY: wy,
        orig: { x: o.x, y: o.y, width: o.width, height: o.height },
      };
      return;
    }

    // Object hit test
    const hit = hitTestObject(wx, wy);
    if (hit) {
      let nextSelection = selectedIds;
      if (e.shiftKey) {
        nextSelection = selectedSet.has(hit.id)
          ? selectedIds.filter((id) => id !== hit.id)
          : [...selectedIds, hit.id];
      } else if (!selectedSet.has(hit.id)) {
        nextSelection = [hit.id];
      }
      setSelectedIds(nextSelection);

      if (canEdit && !hit.locked) {
        const origins = new Map<string, { x: number; y: number }>();
        for (const id of nextSelection) {
          const obj = objectsById.get(id);
          if (obj && obj.type !== 'connector' && !obj.locked) {
            origins.set(id, { x: obj.x, y: obj.y });
          }
        }
        if (origins.size > 0) {
          interactionRef.current = { kind: 'drag', startWX: wx, startWY: wy, origins };
        }
      }
      return;
    }

    // Empty canvas -> marquee selection
    if (!e.shiftKey) setSelectedIds([]);
    interactionRef.current = {
      kind: 'marquee',
      startWX: wx,
      startWY: wy,
      curWX: wx,
      curWY: wy,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { sx, sy } = getLocalPointer(e);
    const { x: wx, y: wy } = screenToWorld(sx, sy, camera);
    onCursorMove(wx, wy, true);

    const state = interactionRef.current;
    if (state.kind === 'pan') {
      setCamera((prev) => ({
        ...prev,
        x: state.origX + (sx - state.startSX),
        y: state.origY + (sy - state.startSY),
      }));
      return;
    }
    if (state.kind === 'drag') {
      const dx = wx - state.startWX;
      const dy = wy - state.startWY;
      const updates: Array<{ id: string; changes: Partial<BoardObject> & Record<string, unknown> }> = [];
      state.origins.forEach((orig, id) => {
        updates.push({
          id,
          changes: { x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) },
        });
      });
      onBatchPatch(updates);
      return;
    }
    if (state.kind === 'resize') {
      const dx = wx - state.startWX;
      const dy = wy - state.startWY;
      let { x, y, width, height } = state.orig;
      const minW = 48;
      const minH = 36;
      if (state.handle.includes('e')) width = Math.max(minW, state.orig.width + dx);
      if (state.handle.includes('s')) height = Math.max(minH, state.orig.height + dy);
      if (state.handle.includes('w')) {
        const nextW = Math.max(minW, state.orig.width - dx);
        x = state.orig.x + (state.orig.width - nextW);
        width = nextW;
      }
      if (state.handle.includes('n')) {
        const nextH = Math.max(minH, state.orig.height - dy);
        y = state.orig.y + (state.orig.height - nextH);
        height = nextH;
      }
      onPatch(state.id, {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
      });
      return;
    }
    if (state.kind === 'connect') {
      state.curX = wx;
      state.curY = wy;
      setTempConnector({
        startX: state.startX,
        startY: state.startY,
        endX: wx,
        endY: wy,
      });
      return;
    }
    if (state.kind === 'marquee') {
      state.curWX = wx;
      state.curWY = wy;
      setMarquee({
        x: Math.min(state.startWX, wx),
        y: Math.min(state.startWY, wy),
        w: Math.abs(wx - state.startWX),
        h: Math.abs(wy - state.startWY),
      });
      return;
    }

    // Hover cursor feedback
    if (tool === 'pan' || spacePressed) {
      setCursorStyle('grab');
    } else if (tool !== 'select') {
      setCursorStyle('crosshair');
    } else if (hitTestHandle(wx, wy)) {
      setCursorStyle('nwse-resize');
    } else if (hitTestConnectorAnchor(wx, wy)) {
      setCursorStyle('crosshair');
    } else if (hitTestObject(wx, wy)) {
      setCursorStyle(canEdit ? 'move' : 'pointer');
    } else {
      setCursorStyle('default');
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const state = interactionRef.current;
    interactionRef.current = { kind: 'idle' };
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (state.kind === 'marquee') {
      const minX = Math.min(state.startWX, state.curWX);
      const maxX = Math.max(state.startWX, state.curWX);
      const minY = Math.min(state.startWY, state.curWY);
      const maxY = Math.max(state.startWY, state.curWY);
      if (maxX - minX > 6 || maxY - minY > 6) {
        const inside = objects
          .filter((o) => {
            if (o.type === 'frame') return false;
            const b = getObjectBounds(o);
            return b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY;
          })
          .map((o) => o.id);
        setSelectedIds(inside);
      }
      setMarquee(null);
    } else if (state.kind === 'connect') {
      const hit = hitTestObject(state.curX, state.curY);
      const endObj =
        hit && hit.type !== 'connector' && hit.type !== 'frame' && hit.id !== state.startObjectId
          ? hit
          : null;
      const dist = Math.hypot(state.curX - state.startX, state.curY - state.startY);
      if (dist > 20 || endObj) {
        const now = Date.now();
        const conn: ConnectorObject = {
          id: makeId('conn'),
          type: 'connector',
          x: Math.min(state.startX, state.curX),
          y: Math.min(state.startY, state.curY),
          width: Math.max(Math.abs(state.curX - state.startX), 1),
          height: Math.max(Math.abs(state.curY - state.startY), 1),
          startObjectId: state.startObjectId,
          endObjectId: endObj?.id ?? null,
          startX: state.startX,
          startY: state.startY,
          endX: endObj ? endObj.x + endObj.width / 2 : state.curX,
          endY: endObj ? endObj.y + endObj.height / 2 : state.curY,
          startArrow: 'none',
          endArrow: 'arrow',
          connectorStyle: 'curved',
          fill: 'transparent',
          stroke: '#475569',
          strokeWidth: 1.8,
          text: '',
          createdBy: userId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        };
        onUpsert(conn);
        setSelectedIds([conn.id]);
        setTool('select');
      }
      setTempConnector(null);
    } else if (state.kind === 'pan') {
      setCursorStyle(tool === 'pan' || spacePressed ? 'grab' : 'default');
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canEdit) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const { x: wx, y: wy } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, camera);
    const hit = hitTestObject(wx, wy);
    if (hit) {
      setSelectedIds([hit.id]);
      setEditingObjectId(hit.id);
    } else {
      createObjectAt('sticky', wx, wy);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { sx, sy } = getLocalPointer(e);
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.0022);
      setCamera((prev) => zoomAtPoint(prev, sx, sy, prev.zoom * factor));
    } else {
      setCamera((prev) => ({
        ...prev,
        x: prev.x - e.deltaX,
        y: prev.y - e.deltaY,
      }));
    }
  };

  // Compute inline text editor position in screen coords
  const editorRect = editingObject && editingObject.type !== 'connector'
    ? (() => {
        const tl = worldToScreen(editingObject.x, editingObject.y, camera);
        return {
          left: tl.x,
          top: editingObject.type === 'frame' ? tl.y - 30 : tl.y,
          width: Math.max(120, editingObject.width * camera.zoom),
          height:
            editingObject.type === 'frame'
              ? 30
              : Math.max(40, editingObject.height * camera.zoom),
        };
      })()
    : null;

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-slate-50">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height, cursor: cursorStyle, touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => onCursorMove(0, 0, false)}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
      />

      {editingObject && editorRect && editingObject.type !== 'connector' && (
        <textarea
          autoFocus
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={commitInlineEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setEditingObjectId(null);
            } else if (e.key === 'Enter' && (editingObject.type === 'frame' || e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              commitInlineEdit();
            }
          }}
          style={{
            left: editorRect.left,
            top: editorRect.top,
            width: editorRect.width,
            height: editorRect.height,
            fontSize: `${Math.max(12, (editingObject.fontSize ?? 14) * camera.zoom)}px`,
            color: editingObject.textColor ?? '#0F172A',
            textAlign: editingObject.textAlign ?? (editingObject.type === 'rectangle' || editingObject.type === 'ellipse' ? 'center' : 'left'),
            background:
              editingObject.type === 'text' || editingObject.type === 'frame'
                ? 'rgba(255,255,255,0.92)'
                : editingObject.fill,
          }}
          placeholder={editingObject.type === 'frame' ? 'Frame title...' : 'Type your idea...'}
          className="absolute z-30 p-3 rounded-lg border-2 border-indigo-500 shadow-float outline-none resize-none select-text-allowed font-medium leading-snug"
        />
      )}
    </div>
  );
};
