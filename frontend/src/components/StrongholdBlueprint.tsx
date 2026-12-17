import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  X,
  Box,
  Layers,
  Route,
  Loader2,
  Compass,
  BookOpen,
  Package,
  RotateCcw,
} from 'lucide-react';
import { fetchBlueprint } from '../api';
import type {
  BlueprintPiece,
  McVersion,
  PortalInfo,
  StrongholdBlueprint as BlueprintData,
} from '../types';

interface StrongholdBlueprintProps {
  seed: string;
  mcVersion: McVersion;
  portal: PortalInfo;
  onClose: () => void;
}

const PIECE_COLORS: Record<string, { fill: string; stroke: string }> = {
  portal_room: { fill: 'rgba(251, 191, 36, 0.36)', stroke: '#fbbf24' },
  library: { fill: 'rgba(245, 158, 11, 0.28)', stroke: '#f59e0b' },
  chest_corridor: { fill: 'rgba(251, 146, 60, 0.28)', stroke: '#fb923c' },
  five_crossing: { fill: 'rgba(56, 189, 248, 0.24)', stroke: '#38bdf8' },
  room_crossing: { fill: 'rgba(45, 212, 191, 0.2)', stroke: '#2dd4bf' },
  prison_hall: { fill: 'rgba(244, 63, 94, 0.22)', stroke: '#fb7185' },
  stairs_down: { fill: 'rgba(167, 139, 250, 0.22)', stroke: '#a78bfa' },
  straight_stairs_down: { fill: 'rgba(129, 140, 248, 0.22)', stroke: '#818cf8' },
  straight: { fill: 'rgba(100, 116, 139, 0.2)', stroke: '#64748b' },
  left_turn: { fill: 'rgba(100, 116, 139, 0.2)', stroke: '#64748b' },
  right_turn: { fill: 'rgba(100, 116, 139, 0.2)', stroke: '#64748b' },
  filler_corridor: { fill: 'rgba(71, 85, 105, 0.2)', stroke: '#475569' },
};

function pieceCenter(p: BlueprintPiece): [number, number, number] {
  return [
    (p.bb.min_x + p.bb.max_x) / 2,
    (p.bb.min_y + p.bb.max_y) / 2,
    (p.bb.min_z + p.bb.max_z) / 2,
  ];
}

export const StrongholdBlueprint: React.FC<StrongholdBlueprintProps> = ({
  seed,
  mcVersion,
  portal,
  onClose,
}) => {
  const [bp, setBp] = useState<BlueprintData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [showPathOnly, setShowPathOnly] = useState(false);
  const [showChests, setShowChests] = useState(true);
  const [ySlice, setYSlice] = useState<number | null>(null);
  const [hoveredPiece, setHoveredPiece] = useState<BlueprintPiece | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  // View transform refs
  const view2D = useRef({ panX: 0, panZ: 0, scale: 6 });
  const view3D = useRef({ yaw: 0.68, pitch: 0.58, zoom: 4.5 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchBlueprint(seed, mcVersion, portal.start_chunk_x, portal.start_chunk_z, ctrl.signal)
      .then((data) => {
        setBp(data);
        const cx = (data.bounds.min_x + data.bounds.max_x) / 2;
        const cz = (data.bounds.min_z + data.bounds.max_z) / 2;
        const span = Math.max(
          24,
          data.bounds.max_x - data.bounds.min_x,
          data.bounds.max_z - data.bounds.min_z
        );
        view2D.current = { panX: cx, panZ: cz, scale: Math.min(10, 440 / span) };
        view3D.current = { yaw: 0.68, pitch: 0.58, zoom: Math.min(7, 360 / span) };
        setRenderTick((t) => t + 1);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Failed to load blueprint');
        }
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [seed, mcVersion, portal.start_chunk_x, portal.start_chunk_z]);

  const pathPieces = useMemo(() => {
    if (!bp) return [];
    return bp.path_indices.map((idx) => bp.pieces[idx]).filter(Boolean);
  }, [bp]);

  const resetCamera = () => {
    if (!bp) return;
    const cx = (bp.bounds.min_x + bp.bounds.max_x) / 2;
    const cz = (bp.bounds.min_z + bp.bounds.max_z) / 2;
    const span = Math.max(
      24,
      bp.bounds.max_x - bp.bounds.min_x,
      bp.bounds.max_z - bp.bounds.min_z
    );
    view2D.current = { panX: cx, panZ: cz, scale: Math.min(10, 440 / span) };
    view3D.current = { yaw: 0.68, pitch: 0.58, zoom: Math.min(7, 360 / span) };
    setRenderTick((t) => t + 1);
  };

  // Render 2D or 3D canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bp) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = rect.width;
    const h = rect.height;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#080c12';
    ctx.fillRect(0, 0, w, h);

    // Subtle blueprint grid
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.05)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const visiblePieces = bp.pieces.filter((p) => {
      if (showPathOnly && !p.on_portal_path) return false;
      if (ySlice !== null && (ySlice < p.bb.min_y - 2 || ySlice > p.bb.max_y + 2)) {
        return false;
      }
      return true;
    });

    if (viewMode === '2d') {
      const { panX, panZ, scale } = view2D.current;
      const toSX = (wx: number) => (wx - panX) * scale + w / 2;
      const toSY = (wz: number) => (wz - panZ) * scale + h / 2;

      // Sort by Y ascending so upper floors draw on top, path & portal room on top
      const sorted = [...visiblePieces].sort((a, b) => {
        const ap = a.is_portal_room ? 2000 : a.is_start ? 1900 : a.on_portal_path ? 1000 : 0;
        const bp2 = b.is_portal_room ? 2000 : b.is_start ? 1900 : b.on_portal_path ? 1000 : 0;
        return a.bb.min_y + ap - (b.bb.min_y + bp2);
      });

      for (const p of sorted) {
        const x0 = toSX(p.bb.min_x);
        const y0 = toSY(p.bb.min_z);
        const pw = (p.bb.max_x - p.bb.min_x + 1) * scale;
        const ph = (p.bb.max_z - p.bb.min_z + 1) * scale;

        const style = p.is_start
          ? { fill: 'rgba(52, 211, 153, 0.34)', stroke: '#34d399' }
          : PIECE_COLORS[p.piece_type] ?? {
              fill: 'rgba(100,116,139,0.2)',
              stroke: '#64748b',
            };

        const isHover = hoveredPiece?.index === p.index;
        ctx.fillStyle = style.fill;
        ctx.fillRect(x0, y0, pw, ph);

        ctx.lineWidth = isHover ? 2.5 : p.is_portal_room || p.is_start ? 2 : p.on_portal_path ? 1.5 : 1;
        ctx.strokeStyle = isHover
          ? '#ffffff'
          : p.on_portal_path && !p.is_portal_room && !p.is_start
          ? '#2dd4bf'
          : style.stroke;
        ctx.strokeRect(x0, y0, pw, ph);

        // Label key rooms
        if (
          (p.is_start || p.is_portal_room || p.piece_type === 'library') &&
          pw > 22
        ) {
          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = p.is_portal_room
            ? '#fde68a'
            : p.is_start
            ? '#a7f3d0'
            : '#fed7aa';
          const tag = p.is_portal_room
            ? `PORTAL ${bp.eye_count}/12`
            : p.is_start
            ? 'START'
            : 'LIB';
          ctx.fillText(tag, x0 + pw / 2, y0 + ph / 2);
        }
      }

      // Shortest path line from Starter Staircase to Portal Room
      if (pathPieces.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.shadowColor = 'rgba(45, 212, 191, 0.65)';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        pathPieces.forEach((p, idx) => {
          const [cx, , cz] = pieceCenter(p);
          const sx = toSX(cx);
          const sy = toSY(cz);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Chests
      if (showChests) {
        for (const p of visiblePieces) {
          for (const ch of p.chests) {
            const sx = toSX(ch.x + 0.5);
            const sy = toSY(ch.z + 0.5);
            ctx.fillStyle = '#fbbf24';
            ctx.strokeStyle = '#090d13';
            ctx.lineWidth = 1.5;
            ctx.fillRect(sx - 3.5, sy - 3.5, 7, 7);
            ctx.strokeRect(sx - 3.5, sy - 3.5, 7, 7);
          }
        }
      }
    } else {
      // 3D Isometric Orbit Projection!
      const { yaw, pitch, zoom } = view3D.current;
      const midX = (bp.bounds.min_x + bp.bounds.max_x) / 2;
      const midY = (bp.bounds.min_y + bp.bounds.max_y) / 2;
      const midZ = (bp.bounds.min_z + bp.bounds.max_z) / 2;

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const project = (x: number, y: number, z: number): [number, number, number] => {
        const dx = x - midX;
        const dy = y - midY;
        const dz = z - midZ;
        const rx = dx * cosY - dz * sinY;
        const rz = dx * sinY + dz * cosY;
        const py = dy * cosP - rz * sinP;
        const depth = dy * sinP + rz * cosP;
        return [w / 2 + rx * zoom, h / 2 - py * zoom, depth];
      };

      // Painter's algorithm sort back-to-front by projected center depth
      const sorted3D = visiblePieces
        .map((p) => {
          const [cx, cy, cz] = pieceCenter(p);
          const [, , depth] = project(cx, cy, cz);
          return { p, depth };
        })
        .sort((a, b) => a.depth - b.depth);

      for (const { p } of sorted3D) {
        const { min_x, min_y, min_z, max_x, max_y, max_z } = p.bb;
        const x1 = max_x + 1;
        const y1 = max_y + 1;
        const z1 = max_z + 1;

        const c = [
          project(min_x, min_y, min_z),
          project(x1, min_y, min_z),
          project(x1, min_y, z1),
          project(min_x, min_y, z1),
          project(min_x, y1, min_z),
          project(x1, y1, min_z),
          project(x1, y1, z1),
          project(min_x, y1, z1),
        ];

        const style = p.is_start
          ? { fill: 'rgba(52, 211, 153, 0.35)', stroke: '#34d399' }
          : PIECE_COLORS[p.piece_type] ?? {
              fill: 'rgba(100,116,139,0.2)',
              stroke: '#64748b',
            };
        const stroke =
          hoveredPiece?.index === p.index
            ? '#ffffff'
            : p.on_portal_path && !p.is_portal_room && !p.is_start
            ? '#2dd4bf'
            : style.stroke;

        // Draw wireframe + shaded top face
        ctx.fillStyle = style.fill;
        ctx.beginPath();
        ctx.moveTo(c[4][0], c[4][1]);
        ctx.lineTo(c[5][0], c[5][1]);
        ctx.lineTo(c[6][0], c[6][1]);
        ctx.lineTo(c[7][0], c[7][1]);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = stroke;
        ctx.lineWidth = p.is_portal_room || p.is_start ? 1.8 : p.on_portal_path ? 1.25 : 0.75;
        const edges = [
          [0, 1], [1, 2], [2, 3], [3, 0],
          [4, 5], [5, 6], [6, 7], [7, 4],
          [0, 4], [1, 5], [2, 6], [3, 7],
        ];
        ctx.beginPath();
        for (const [a, b] of edges) {
          ctx.moveTo(c[a][0], c[a][1]);
          ctx.lineTo(c[b][0], c[b][1]);
        }
        ctx.stroke();
      }

      // 3D shortest path spine
      if (pathPieces.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2.8;
        ctx.shadowColor = 'rgba(45, 212, 191, 0.8)';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        pathPieces.forEach((p, idx) => {
          const [cx, cy, cz] = pieceCenter(p);
          const [sx, sy] = project(cx, cy, cz);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }, [bp, viewMode, showPathOnly, showChests, ySlice, hoveredPiece, pathPieces, renderTick]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !bp) return;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.x;
      const dy = e.clientY - dragRef.current.y;
      dragRef.current = { active: true, x: e.clientX, y: e.clientY };

      if (viewMode === '2d') {
        view2D.current.panX -= dx / view2D.current.scale;
        view2D.current.panZ -= dy / view2D.current.scale;
      } else {
        view3D.current.yaw += dx * 0.008;
        view3D.current.pitch = Math.max(-1.4, Math.min(1.4, view3D.current.pitch + dy * 0.008));
      }
      setRenderTick((t) => t + 1);
      return;
    }

    if (viewMode === '2d') {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const { panX, panZ, scale } = view2D.current;
      const wx = (mx - rect.width / 2) / scale + panX;
      const wz = (my - rect.height / 2) / scale + panZ;

      const hit = [...bp.pieces]
        .reverse()
        .find(
          (p) =>
            (!showPathOnly || p.on_portal_path) &&
            (ySlice === null || (ySlice >= p.bb.min_y - 2 && ySlice <= p.bb.max_y + 2)) &&
            wx >= p.bb.min_x &&
            wx <= p.bb.max_x + 1 &&
            wz >= p.bb.min_z &&
            wz <= p.bb.max_z + 1
        );
      setHoveredPiece(hit ?? null);
    }
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1 / 1.18 : 1.18;
    if (viewMode === '2d') {
      view2D.current.scale = Math.max(1.2, Math.min(28, view2D.current.scale * factor));
    } else {
      view3D.current.zoom = Math.max(1, Math.min(20, view3D.current.zoom * factor));
    }
    setRenderTick((t) => t + 1);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-5xl h-[86vh] rounded-2xl bg-[#0d131c] border border-slate-700/80 shadow-[0_24px_80px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-[#121c29] to-[#0d131c]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-500/15 border border-teal-500/35 flex items-center justify-center">
              <Compass className="w-4 h-4 text-teal-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <span>Stronghold #{portal.stronghold_index} Floorplan Blueprint</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/40">
                  {portal.eye_count}/12 Eyes
                </span>
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                Start ({portal.start_x}, {portal.start_z}) → Portal ({portal.portal_x},{' '}
                {portal.portal_y}, {portal.portal_z})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 2D / 3D toggle */}
            <div className="flex items-center p-0.5 rounded-lg bg-[#090d13] border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className={`px-2.5 py-1 rounded-md font-medium transition flex items-center gap-1 cursor-pointer ${
                  viewMode === '2d'
                    ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                2D Plan
              </button>
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`px-2.5 py-1 rounded-md font-medium transition flex items-center gap-1 cursor-pointer ${
                  viewMode === '3d'
                    ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                3D Orbit
              </button>
            </div>

            <button
              type="button"
              onClick={resetCamera}
              title="Reset view"
              className="p-1.5 rounded-lg text-slate-400 hover:text-teal-300 hover:bg-slate-800 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Blueprint"
              title="Close (Esc)"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Canvas Viewport */}
          <div className="relative flex-1 min-w-0 bg-[#080c12]">
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center text-teal-300 gap-2 text-xs">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating exact vanilla stronghold layout...</span>
              </div>
            )}
            {error && (
              <div className="absolute inset-0 flex items-center justify-center text-rose-300 text-xs">
                {error}
              </div>
            )}
            <canvas
              ref={canvasRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onWheel={handleWheel}
              className="w-full h-full block cursor-grab active:cursor-grabbing"
            />

            {/* Controls Overlay (Bottom-Left) */}
            {bp && (
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0d131d]/92 border border-slate-700/80 text-xs">
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPathOnly}
                      onChange={(e) => setShowPathOnly(e.target.checked)}
                      className="accent-teal-400 cursor-pointer"
                    />
                    <span>Shortest Path Only</span>
                  </label>
                  <span className="text-slate-700">|</span>
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showChests}
                      onChange={(e) => setShowChests(e.target.checked)}
                      className="accent-amber-400 cursor-pointer"
                    />
                    <span>Chests ({bp.total_chests})</span>
                  </label>
                  <span className="text-slate-700">|</span>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 text-[11px]">
                      Y Slice: <strong className="font-mono text-teal-300">{ySlice ?? 'All'}</strong>
                    </span>
                    <input
                      type="range"
                      min={bp.bounds.min_y}
                      max={bp.bounds.max_y}
                      value={ySlice ?? bp.portal_y}
                      onChange={(e) => setYSlice(Number(e.target.value))}
                      className="w-24 accent-teal-400 cursor-pointer"
                    />
                    {ySlice !== null && (
                      <button
                        type="button"
                        onClick={() => setYSlice(null)}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                      >
                        All
                      </button>
                    )}
                  </div>
                </div>

                {hoveredPiece && (
                  <div className="px-3 py-1.5 rounded-xl bg-[#0d131d]/95 border border-teal-500/40 text-xs font-mono text-slate-200">
                    <span className="font-sans font-semibold text-teal-300 mr-2">
                      {hoveredPiece.label}
                    </span>
                    <span>
                      Y:{hoveredPiece.bb.min_y}..{hoveredPiece.bb.max_y} · D{hoveredPiece.depth} ·{' '}
                      {hoveredPiece.orientation}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Legend Top-Left */}
            <div className="absolute top-3 left-3 px-2.5 py-1.5 rounded-xl bg-[#0d131d]/90 border border-slate-800 text-[10px] text-slate-300 flex items-center gap-2.5">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400/50 border border-emerald-400" />
                Start
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-400/50 border border-amber-400" />
                Portal
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-500" />
                Library
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 bg-amber-400 inline-block" />
                Chest
              </span>
              <span className="text-slate-500 hidden sm:inline">
                {viewMode === '3d' ? 'Drag to rotate · Scroll to zoom' : 'Drag to pan · Scroll to zoom'}
              </span>
            </div>
          </div>

          {/* Right Shortest-Path Sidebar */}
          {bp && (
            <div className="w-72 shrink-0 border-l border-slate-800 bg-[#0b1018] flex flex-col">
              <div className="p-3.5 border-b border-slate-800 space-y-2">
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-lg bg-[#121925] border border-slate-800 py-1.5">
                    <div className="text-[10px] text-slate-400">Rooms</div>
                    <div className="font-mono text-xs font-bold text-slate-100">
                      {bp.total_pieces}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#121925] border border-slate-800 py-1.5">
                    <div className="text-[10px] text-slate-400 flex items-center justify-center gap-1">
                      <BookOpen className="w-2.5 h-2.5 text-amber-400" />
                      Libs
                    </div>
                    <div className="font-mono text-xs font-bold text-amber-300">
                      {bp.total_libraries}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#121925] border border-slate-800 py-1.5">
                    <div className="text-[10px] text-slate-400 flex items-center justify-center gap-1">
                      <Package className="w-2.5 h-2.5 text-amber-300" />
                      Chests
                    </div>
                    <div className="font-mono text-xs font-bold text-amber-200">
                      {bp.total_chests}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="font-semibold text-teal-300 flex items-center gap-1.5">
                    <Route className="w-3.5 h-3.5" />
                    Shortest Path ({pathPieces.length} rooms)
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    ΔY {bp.portal_y - bp.start_y >= 0 ? '+' : ''}
                    {bp.portal_y - bp.start_y}
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {pathPieces.map((p, step) => {
                  const [cx, , cz] = pieceCenter(p);
                  return (
                    <button
                      key={p.index}
                      type="button"
                      onMouseEnter={() => setHoveredPiece(p)}
                      onMouseLeave={() => setHoveredPiece(null)}
                      onClick={() => {
                        view2D.current.panX = cx;
                        view2D.current.panZ = cz;
                        view2D.current.scale = Math.max(view2D.current.scale, 8);
                        setRenderTick((t) => t + 1);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg border text-xs transition cursor-pointer ${
                        p.is_portal_room
                          ? 'bg-amber-400/12 border-amber-400/40 text-amber-200'
                          : p.is_start
                          ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-200'
                          : 'bg-[#111824] border-slate-800/80 text-slate-200 hover:border-teal-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">
                          {step + 1}. {p.label}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          Y={p.bb.min_y}
                        </span>
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 mt-0.5 flex items-center justify-between">
                        <span>
                          ({Math.round(cx)}, {Math.round(cz)}) · {p.orientation}
                        </span>
                        {p.chests.length > 0 && (
                          <span className="text-amber-300">{p.chests.length} chest</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
