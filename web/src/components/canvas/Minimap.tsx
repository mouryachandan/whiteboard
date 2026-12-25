import React from 'react';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { getObjectBounds, type BoardObject } from '@mirro/shared';
import type { Camera } from '../../lib/viewport';

interface MinimapProps {
  objects: BoardObject[];
  camera: Camera;
  viewport: { width: number; height: number };
  onZoomChange: (nextZoom: number) => void;
  onFit: () => void;
}

export const Minimap: React.FC<MinimapProps> = ({
  objects,
  camera,
  viewport,
  onZoomChange,
  onFit,
}) => {
  const mapW = 148;
  const mapH = 92;

  let minX = 0;
  let minY = 0;
  let maxX = 1200;
  let maxY = 800;

  if (objects.length > 0) {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
    for (const o of objects) {
      const b = getObjectBounds(o);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    const pad = 200;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;
  }

  const worldW = Math.max(maxX - minX, 400);
  const worldH = Math.max(maxY - minY, 300);
  const scale = Math.min(mapW / worldW, mapH / worldH);

  const viewWorldX = -camera.x / camera.zoom;
  const viewWorldY = -camera.y / camera.zoom;
  const viewWorldW = viewport.width / camera.zoom;
  const viewWorldH = viewport.height / camera.zoom;

  return (
    <div className="absolute bottom-16 right-3 md:bottom-4 md:left-4 md:right-auto z-20 flex flex-col gap-2">
      <div className="hidden md:block w-[148px] h-[92px] rounded-xl bg-white/90 backdrop-blur-md border border-slate-200/80 shadow-pill overflow-hidden relative">
        <svg width={mapW} height={mapH} className="block">
          {objects.slice(0, 600).map((o) => {
            if (o.type === 'connector') return null;
            const x = (o.x - minX) * scale;
            const y = (o.y - minY) * scale;
            const w = Math.max(2, o.width * scale);
            const h = Math.max(2, o.height * scale);
            return (
              <rect
                key={o.id}
                x={x}
                y={y}
                width={w}
                height={h}
                rx={1}
                fill={o.type === 'frame' ? '#E2E8F0' : o.fill || '#94A3B8'}
                opacity={o.type === 'frame' ? 0.55 : 0.9}
              />
            );
          })}
          <rect
            x={(viewWorldX - minX) * scale}
            y={(viewWorldY - minY) * scale}
            width={Math.max(4, viewWorldW * scale)}
            height={Math.max(4, viewWorldH * scale)}
            fill="rgba(79,70,229,0.08)"
            stroke="#4F46E5"
            strokeWidth={1.2}
            rx={2}
          />
        </svg>
        <span className="absolute bottom-1 right-1.5 text-[9px] font-medium text-slate-400">
          {objects.length} objs
        </span>
      </div>

      <div className="flex items-center gap-0.5 p-1 bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-xl shadow-pill w-fit">
        <button
          type="button"
          onClick={() => onZoomChange(camera.zoom / 1.2)}
          title="Zoom out"
          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(1)}
          title="Reset to 100%"
          className="px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg min-w-[46px] text-center tabular-nums"
        >
          {Math.round(camera.zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(camera.zoom * 1.2)}
          title="Zoom in"
          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-slate-200 mx-0.5" />
        <button
          type="button"
          onClick={onFit}
          title="Fit all objects"
          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
