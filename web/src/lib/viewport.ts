import type { BoardObject } from '@mirro/shared';
import { getObjectBounds } from '@mirro/shared';

export interface Camera {
  x: number; // Screen offset X of world origin (0,0)
  y: number; // Screen offset Y of world origin (0,0)
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

export function screenToWorld(
  sx: number,
  sy: number,
  camera: Camera,
): { x: number; y: number } {
  return {
    x: (sx - camera.x) / camera.zoom,
    y: (sy - camera.y) / camera.zoom,
  };
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: Camera,
): { x: number; y: number } {
  return {
    x: wx * camera.zoom + camera.x,
    y: wy * camera.zoom + camera.y,
  };
}

export function zoomAtPoint(
  camera: Camera,
  screenX: number,
  screenY: number,
  nextZoom: number,
): Camera {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
  const worldBefore = screenToWorld(screenX, screenY, camera);
  return {
    zoom: clamped,
    x: screenX - worldBefore.x * clamped,
    y: screenY - worldBefore.y * clamped,
  };
}

export function fitObjectsInView(
  objects: BoardObject[],
  viewportWidth: number,
  viewportHeight: number,
  padding = 90,
): Camera {
  if (objects.length === 0) {
    return { x: viewportWidth * 0.2, y: viewportHeight * 0.15, zoom: 1 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const obj of objects) {
    const b = getObjectBounds(obj);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  const contentW = Math.max(maxX - minX, 100);
  const contentH = Math.max(maxY - minY, 100);
  const availW = Math.max(viewportWidth - padding * 2, 200);
  const availH = Math.max(viewportHeight - padding * 2, 200);
  const zoom = Math.max(MIN_ZOOM, Math.min(1.25, Math.min(availW / contentW, availH / contentH)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    zoom,
    x: viewportWidth / 2 - cx * zoom,
    y: viewportHeight / 2 - cy * zoom,
  };
}

export function getViewportWorldBounds(
  camera: Camera,
  width: number,
  height: number,
  margin = 80,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const topLeft = screenToWorld(-margin, -margin, camera);
  const bottomRight = screenToWorld(width + margin, height + margin, camera);
  return {
    minX: topLeft.x,
    minY: topLeft.y,
    maxX: bottomRight.x,
    maxY: bottomRight.y,
  };
}
