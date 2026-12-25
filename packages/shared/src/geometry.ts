import type { BoardObject, ConnectorObject } from './schemas.js';

export interface ObjectBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function getObjectBounds(obj: BoardObject): ObjectBounds {
  if (obj.type === 'connector') {
    return {
      minX: Math.min(obj.startX, obj.endX),
      minY: Math.min(obj.startY, obj.endY),
      maxX: Math.max(obj.startX, obj.endX),
      maxY: Math.max(obj.startY, obj.endY),
    };
  }
  return {
    minX: obj.x,
    minY: obj.y,
    maxX: obj.x + obj.width,
    maxY: obj.y + obj.height,
  };
}

function getBoxAnchorTowards(
  box: { x: number; y: number; width: number; height: number },
  targetX: number,
  targetY: number,
): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return {
      x: dx >= 0 ? box.x + box.width : box.x,
      y: cy,
    };
  }
  return {
    x: cx,
    y: dy >= 0 ? box.y + box.height : box.y,
  };
}

export function getConnectorEndpoints(
  conn: ConnectorObject,
  objectsById: Map<string, BoardObject>,
): { startX: number; startY: number; endX: number; endY: number } {
  const startObj = conn.startObjectId ? objectsById.get(conn.startObjectId) : undefined;
  const endObj = conn.endObjectId ? objectsById.get(conn.endObjectId) : undefined;

  const endRefX = endObj && endObj.type !== 'connector' ? endObj.x + endObj.width / 2 : conn.endX;
  const endRefY = endObj && endObj.type !== 'connector' ? endObj.y + endObj.height / 2 : conn.endY;
  const startRefX =
    startObj && startObj.type !== 'connector' ? startObj.x + startObj.width / 2 : conn.startX;
  const startRefY =
    startObj && startObj.type !== 'connector' ? startObj.y + startObj.height / 2 : conn.startY;

  const start =
    startObj && startObj.type !== 'connector'
      ? getBoxAnchorTowards(startObj, endRefX, endRefY)
      : { x: conn.startX, y: conn.startY };

  const end =
    endObj && endObj.type !== 'connector'
      ? getBoxAnchorTowards(endObj, startRefX, startRefY)
      : { x: conn.endX, y: conn.endY };

  return {
    startX: start.x,
    startY: start.y,
    endX: end.x,
    endY: end.y,
  };
}

