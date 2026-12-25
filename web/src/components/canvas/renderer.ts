import {
  getConnectorEndpoints,
  type BoardObject,
  type ConnectorObject,
  type FrameObject,
  type StickyNoteObject,
} from '@mirro/shared';
import type { Camera } from './../../lib/viewport';
import type { PeerState } from './../../lib/yjsClient';

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  width: number,
  height: number,
): void {
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Adaptive grid spacing so zooming far out stays crisp & uncluttered
  let step = 40;
  if (camera.zoom < 0.3) step = 160;
  else if (camera.zoom < 0.6) step = 80;
  else if (camera.zoom > 2.2) step = 20;

  const screenStep = step * camera.zoom;
  if (screenStep < 10) return;

  const offsetX = ((camera.x % screenStep) + screenStep) % screenStep;
  const offsetY = ((camera.y % screenStep) + screenStep) % screenStep;

  // Light subtle dots + major faint lines
  ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
  const dotSize = camera.zoom < 0.5 ? 1.5 : 2;
  const half = dotSize / 2;

  for (let x = offsetX; x < width; x += screenStep) {
    for (let y = offsetY; y < height; y += screenStep) {
      ctx.fillRect(x - half, y - half, dotSize, dotSize);
    }
  }
}

export function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  maxHeight: number,
  fontSize: number,
  color: string,
  align: CanvasTextAlign = 'left',
  verticalCenter = false,
  fontWeight: string = 'normal',
): void {
  if (!text) return;
  const weight =
    fontWeight === 'bold'
      ? '700'
      : fontWeight === 'semibold'
        ? '600'
        : fontWeight === 'medium'
          ? '500'
          : '400';
  ctx.font = `${weight} ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';

  const lineHeight = fontSize * 1.38;
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  const maxLines = Math.max(1, Math.floor(maxHeight / lineHeight));
  const visible = lines.slice(0, maxLines);
  const totalHeight = visible.length * lineHeight;
  let startY = verticalCenter ? y + Math.max(0, (maxHeight - totalHeight) / 2) : y;
  const drawX =
    align === 'center' ? x + maxWidth / 2 : align === 'right' ? x + maxWidth : x;

  for (let i = 0; i < visible.length; i++) {
    let line = visible[i];
    if (i === maxLines - 1 && lines.length > maxLines) {
      line = line.length > 3 ? `${line.slice(0, -1)}…` : `${line}…`;
    }
    ctx.fillText(line, drawX, startY + i * lineHeight, maxWidth);
  }
}

export function drawBoardObject(
  ctx: CanvasRenderingContext2D,
  obj: BoardObject,
  objectsById: Map<string, BoardObject>,
  zoom: number,
  commentCount = 0,
  isEditing = false,
): void {
  ctx.save();
  ctx.globalAlpha = obj.opacity ?? 1;

  if (obj.type === 'frame') {
    drawFrame(ctx, obj, zoom, isEditing);
  } else if (obj.type === 'sticky') {
    drawSticky(ctx, obj, zoom, isEditing);
  } else if (obj.type === 'rectangle') {
    roundRectPath(ctx, obj.x, obj.y, obj.width, obj.height, obj.borderRadius ?? 8);
    ctx.fillStyle = obj.fill;
    ctx.fill();
    if ((obj.strokeWidth ?? 1.5) > 0) {
      ctx.strokeStyle = obj.stroke;
      ctx.lineWidth = obj.strokeWidth ?? 1.5;
      ctx.stroke();
    }
    if (!isEditing && obj.text && zoom > 0.16) {
      drawWrappedText(
        ctx,
        obj.text,
        obj.x + 14,
        obj.y + 10,
        Math.max(10, obj.width - 28),
        Math.max(10, obj.height - 20),
        obj.fontSize ?? 13,
        obj.textColor ?? '#0F172A',
        obj.textAlign ?? 'center',
        true,
        obj.fontWeight ?? 'medium',
      );
    }
  } else if (obj.type === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(
      obj.x + obj.width / 2,
      obj.y + obj.height / 2,
      Math.max(1, obj.width / 2),
      Math.max(1, obj.height / 2),
      0,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = obj.fill;
    ctx.fill();
    if ((obj.strokeWidth ?? 1.5) > 0) {
      ctx.strokeStyle = obj.stroke;
      ctx.lineWidth = obj.strokeWidth ?? 1.5;
      ctx.stroke();
    }
    if (!isEditing && obj.text && zoom > 0.16) {
      drawWrappedText(
        ctx,
        obj.text,
        obj.x + obj.width * 0.14,
        obj.y + obj.height * 0.14,
        Math.max(10, obj.width * 0.72),
        Math.max(10, obj.height * 0.72),
        obj.fontSize ?? 13,
        obj.textColor ?? '#0F172A',
        obj.textAlign ?? 'center',
        true,
        obj.fontWeight ?? 'medium',
      );
    }
  } else if (obj.type === 'text') {
    if (!isEditing) {
      drawWrappedText(
        ctx,
        obj.text || 'Text',
        obj.x + 4,
        obj.y + 4,
        Math.max(20, obj.width - 8),
        Math.max(20, obj.height - 8),
        obj.fontSize ?? 16,
        obj.text ? (obj.textColor ?? '#0F172A') : '#94A3B8',
        obj.textAlign ?? 'left',
        false,
        obj.fontWeight ?? 'medium',
      );
    }
  } else if (obj.type === 'connector') {
    drawConnector(ctx, obj, objectsById, zoom);
  }

  // Comment badge on objects with open threads
  if (commentCount > 0 && obj.type !== 'connector' && zoom > 0.25) {
    const bx = obj.x + obj.width - 4;
    const by = obj.y - 6;
    ctx.beginPath();
    ctx.arc(bx, by, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#4F46E5';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(commentCount), bx, by + 0.5);
  }

  ctx.restore();
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  obj: FrameObject,
  zoom: number,
  isEditing: boolean,
): void {
  // Title pill above frame
  if (!isEditing && zoom > 0.14) {
    ctx.font = `${obj.isCluster ? '600' : '600'} 13px Inter, sans-serif`;
    const title = obj.title || 'Frame';
    ctx.fillStyle = obj.isCluster ? '#4338CA' : '#475569';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(title, obj.x + 2, obj.y - 8);
  }

  roundRectPath(ctx, obj.x, obj.y, obj.width, obj.height, 14);
  ctx.fillStyle = obj.fill || '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = obj.stroke || '#CBD5E1';
  ctx.lineWidth = obj.strokeWidth ?? 1.5;
  if (obj.isCluster) {
    ctx.setLineDash([6, 4]);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  if (obj.text && zoom > 0.25) {
    drawWrappedText(
      ctx,
      obj.text,
      obj.x + 18,
      obj.y + 16,
      Math.max(20, obj.width - 36),
      40,
      12,
      '#64748B',
      'left',
      false,
      'normal',
    );
  }
}

function drawSticky(
  ctx: CanvasRenderingContext2D,
  obj: StickyNoteObject,
  zoom: number,
  isEditing: boolean,
): void {
  if (zoom > 0.32) {
    ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
  }

  roundRectPath(ctx, obj.x, obj.y, obj.width, obj.height, 6);
  ctx.fillStyle = obj.fill || '#FEF3C7';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.strokeStyle = obj.stroke || 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = obj.strokeWidth ?? 1;
  ctx.stroke();

  if (zoom > 0.18 && !isEditing) {
    drawWrappedText(
      ctx,
      obj.text,
      obj.x + 16,
      obj.y + 16,
      Math.max(20, obj.width - 32),
      Math.max(20, obj.height - 44),
      obj.fontSize ?? 14,
      obj.textColor ?? '#1E293B',
      obj.textAlign ?? 'left',
      false,
      obj.fontWeight ?? 'normal',
    );
  }

  if (zoom > 0.42 && (obj.theme || obj.authorName)) {
    const label = obj.theme ? `# ${obj.theme}` : obj.authorName!;
    ctx.font = '500 10.5px Inter, sans-serif';
    ctx.fillStyle = 'rgba(30, 41, 59, 0.5)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, obj.x + 16, obj.y + obj.height - 10, obj.width - 32);
  }
}

function drawConnector(
  ctx: CanvasRenderingContext2D,
  conn: ConnectorObject,
  objectsById: Map<string, BoardObject>,
  zoom: number,
): void {
  const { startX, startY, endX, endY } = getConnectorEndpoints(conn, objectsById);
  const style = conn.connectorStyle ?? 'curved';
  ctx.strokeStyle = conn.stroke || '#475569';
  ctx.lineWidth = conn.strokeWidth ?? 1.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (conn.dashed) {
    ctx.setLineDash([7, 5]);
  }

  const dx = endX - startX;
  const dy = endY - startY;
  let midX = (startX + endX) / 2;
  let midY = (startY + endY) / 2;
  let endAngle = Math.atan2(dy, dx);
  let startAngle = Math.atan2(-dy, -dx);

  ctx.beginPath();
  ctx.moveTo(startX, startY);

  if (style === 'curved') {
    const cx1 = startX + dx * 0.45;
    const cy1 = startY;
    const cx2 = endX - dx * 0.45;
    const cy2 = endY;
    ctx.bezierCurveTo(cx1, cy1, cx2, cy2, endX, endY);
    endAngle = Math.atan2(endY - cy2, endX - cx2);
    startAngle = Math.atan2(startY - cy1, startX - cx1);
    midX = 0.125 * startX + 0.375 * cx1 + 0.375 * cx2 + 0.125 * endX;
    midY = 0.125 * startY + 0.375 * cy1 + 0.375 * cy2 + 0.125 * endY;
  } else if (style === 'orthogonal') {
    const hx = (startX + endX) / 2;
    ctx.lineTo(hx, startY);
    ctx.lineTo(hx, endY);
    ctx.lineTo(endX, endY);
    endAngle = Math.atan2(0, endX - hx || dx);
    startAngle = Math.atan2(0, startX - hx || -dx);
    midX = hx;
    midY = (startY + endY) / 2;
  } else {
    ctx.lineTo(endX, endY);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  if ((conn.endArrow ?? 'arrow') === 'arrow') {
    drawArrowHead(ctx, endX, endY, endAngle, 10, conn.stroke || '#475569');
  } else if (conn.endArrow === 'dot') {
    ctx.beginPath();
    ctx.arc(endX, endY, 4, 0, Math.PI * 2);
    ctx.fillStyle = conn.stroke || '#475569';
    ctx.fill();
  }

  if (conn.startArrow === 'arrow') {
    drawArrowHead(ctx, startX, startY, startAngle, 10, conn.stroke || '#475569');
  } else if (conn.startArrow === 'dot') {
    ctx.beginPath();
    ctx.arc(startX, startY, 4, 0, Math.PI * 2);
    ctx.fillStyle = conn.stroke || '#475569';
    ctx.fill();
  }

  if (conn.text && zoom > 0.3) {
    ctx.font = `500 ${conn.fontSize ?? 11}px Inter, sans-serif`;
    const metrics = ctx.measureText(conn.text);
    const padX = 7;
    const w = metrics.width + padX * 2;
    const h = 20;
    roundRectPath(ctx, midX - w / 2, midY - h / 2, w, h, 6);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = conn.textColor ?? '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(conn.text, midX, midY + 0.5);
  }
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.48);
  ctx.lineTo(-size, size * 0.48);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  selected: BoardObject[],
  zoom: number,
  showHandles: boolean,
): void {
  if (selected.length === 0) return;
  const inv = 1 / zoom;

  if (selected.length === 1 && selected[0].type !== 'connector') {
    const o = selected[0];
    ctx.save();
    ctx.strokeStyle = '#4F46E5';
    ctx.lineWidth = 1.6 * inv;
    ctx.strokeRect(o.x, o.y, o.width, o.height);

    if (showHandles && !o.locked) {
      const hs = 8 * inv;
      const pts = getResizeHandles(o);
      for (const p of pts) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#4F46E5';
        ctx.lineWidth = 1.6 * inv;
        ctx.beginPath();
        ctx.rect(p.x - hs / 2, p.y - hs / 2, hs, hs);
        ctx.fill();
        ctx.stroke();
      }
      // Connection anchor dots
      const anchors = [
        { x: o.x + o.width / 2, y: o.y - 14 * inv },
        { x: o.x + o.width + 14 * inv, y: o.y + o.height / 2 },
        { x: o.x + o.width / 2, y: o.y + o.height + 14 * inv },
        { x: o.x - 14 * inv, y: o.y + o.height / 2 },
      ];
      for (const a of anchors) {
        ctx.beginPath();
        ctx.arc(a.x, a.y, 4.5 * inv, 0, Math.PI * 2);
        ctx.fillStyle = '#6366F1';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.4 * inv;
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  // Multi-selection or single connector highlight
  ctx.save();
  for (const o of selected) {
    if (o.type === 'connector') {
      ctx.strokeStyle = '#4F46E5';
      ctx.lineWidth = 2.5 * inv;
      ctx.beginPath();
      ctx.arc(o.startX, o.startY, 4.5 * inv, 0, Math.PI * 2);
      ctx.arc(o.endX, o.endY, 4.5 * inv, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#4F46E5';
      ctx.lineWidth = 1.4 * inv;
      ctx.strokeRect(o.x, o.y, o.width, o.height);
    }
  }
  ctx.restore();
}

export type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export function getResizeHandles(o: BoardObject): Array<{ name: HandleName; x: number; y: number }> {
  return [
    { name: 'nw', x: o.x, y: o.y },
    { name: 'n', x: o.x + o.width / 2, y: o.y },
    { name: 'ne', x: o.x + o.width, y: o.y },
    { name: 'e', x: o.x + o.width, y: o.y + o.height / 2 },
    { name: 'se', x: o.x + o.width, y: o.y + o.height },
    { name: 's', x: o.x + o.width / 2, y: o.y + o.height },
    { name: 'sw', x: o.x, y: o.y + o.height },
    { name: 'w', x: o.x, y: o.y + o.height / 2 },
  ];
}

export function drawPeerSelections(
  ctx: CanvasRenderingContext2D,
  peers: PeerState[],
  objectsById: Map<string, BoardObject>,
  zoom: number,
): void {
  const inv = 1 / zoom;
  ctx.save();
  for (const peer of peers) {
    const color = peer.state.user?.color ?? '#2563EB';
    const selectedIds = peer.state.selectedIds ?? [];
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 * inv;
    ctx.setLineDash([4 * inv, 3 * inv]);
    for (const id of selectedIds) {
      const obj = objectsById.get(id);
      if (!obj || obj.type === 'connector') continue;
      ctx.strokeRect(obj.x - 2 * inv, obj.y - 2 * inv, obj.width + 4 * inv, obj.height + 4 * inv);
    }
  }
  ctx.setLineDash([]);
  ctx.restore();
}

export function drawPeerCursors(
  ctx: CanvasRenderingContext2D,
  peers: PeerState[],
  camera: Camera,
): void {
  for (const peer of peers) {
    const cursor = peer.state.cursor;
    if (!cursor || !cursor.visible) continue;
    const sx = cursor.x * camera.zoom + camera.x;
    const sy = cursor.y * camera.zoom + camera.y;
    const color = peer.state.user?.color ?? '#2563EB';
    const name = peer.state.user?.name ?? 'Guest';

    ctx.save();
    ctx.translate(sx, sy);

    // Crisp pointer arrow
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 16);
    ctx.lineTo(4.8, 12.2);
    ctx.lineTo(9.5, 19);
    ctx.lineTo(11.8, 17.6);
    ctx.lineTo(7.2, 10.9);
    ctx.lineTo(12.8, 10.4);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // Username pill
    ctx.font = '600 11px Inter, sans-serif';
    const tw = ctx.measureText(name).width;
    const px = 14;
    const py = 14;
    roundRectPath(ctx, px, py, tw + 14, 20, 10);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, px + 7, py + 10.5);

    ctx.restore();
  }
}
