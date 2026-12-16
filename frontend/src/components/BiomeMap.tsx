import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Plus,
  Minus,
  Layers,
  Home,
  Maximize2,
  CircleDot,
  Navigation2,
  Eye,
} from 'lucide-react';
import { fetchBiomeAt, tileUrl } from '../api';
import {
  eyeTierColor,
  type BiomePointResponse,
  type MapLayers,
  type McVersion,
  type PortalInfo,
  type SeedAnalysis,
} from '../types';

export interface MapCameraCommand {
  id: number;
  x: number;
  z: number;
  blocksPerPx: number;
}

interface BiomeMapProps {
  seed: string;
  mcVersion: McVersion;
  analysis: SeedAnalysis | null;
  selectedPortalId: number | null;
  hoveredPortalId: number | null;
  cameraCommand: MapCameraCommand | null;
  layers: MapLayers;
  onToggleLayer: (key: keyof MapLayers) => void;
  onSelectPortal: (portal: PortalInfo | null) => void;
  onHoverPortal: (id: number | null) => void;
}

interface TileEntry {
  img: HTMLImageElement;
  loaded: boolean;
  error: boolean;
}

const TILE_SIZE = 256;
const SCALES = [1, 4, 16, 64, 256] as const;

// Exact Minecraft Java Edition 1.9+ Stronghold Rings (1..8) in blocks
const STRONGHOLD_RINGS = Array.from({ length: 8 }, (_, r) => ({
  ring: r + 1,
  minR: (128 + 192 * r - 40) * 16,
  maxR: (128 + 192 * r + 40) * 16,
  midR: (128 + 192 * r) * 16,
}));

function chooseScale(blocksPerPx: number): number {
  if (blocksPerPx <= 1.5) return 1;
  if (blocksPerPx <= 6) return 4;
  if (blocksPerPx <= 24) return 16;
  if (blocksPerPx <= 96) return 64;
  return 256;
}

function chooseGridStep(blocksPerPx: number): number {
  const target = blocksPerPx * 110;
  const steps = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384];
  for (const s of steps) {
    if (s >= target) return s;
  }
  return 16384;
}

export const BiomeMap: React.FC<BiomeMapProps> = ({
  seed,
  mcVersion,
  analysis,
  selectedPortalId,
  hoveredPortalId,
  cameraCommand,
  layers,
  onToggleLayer,
  onSelectPortal,
  onHoverPortal,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Camera ref (mutated at 60fps without React re-renders)
  const camRef = useRef({
    cx: 0,
    cz: 0,
    blocksPerPx: 14, // Starts nicely showing Ring 1 + Spawn!
  });

  // Smooth fly-to animation target
  const flyRef = useRef<{
    startX: number;
    startZ: number;
    startBpp: number;
    targetX: number;
    targetZ: number;
    targetBpp: number;
    startTime: number;
    duration: number;
  } | null>(null);

  // Client tile cache
  const tileCacheRef = useRef<Map<string, TileEntry>>(new Map());
  const dragRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    camStartX: number;
    camStartZ: number;
  }>({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartZ: 0,
  });

  // Live props mirrors for canvas render loop
  const propsRef = useRef({
    seed,
    mcVersion,
    analysis,
    selectedPortalId,
    hoveredPortalId,
    layers,
  });
  propsRef.current = {
    seed,
    mcVersion,
    analysis,
    selectedPortalId,
    hoveredPortalId,
    layers,
  };

  // HUD / UI popover states
  const [cursorCoords, setCursorCoords] = useState<{ x: number; z: number } | null>(null);
  const [cursorBiome, setCursorBiome] = useState<BiomePointResponse | null>(null);
  const [mapHoverPortal, setMapHoverPortal] = useState<{
    portal: PortalInfo;
    screenX: number;
    screenY: number;
  } | null>(null);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpX, setJumpX] = useState('');
  const [jumpZ, setJumpZ] = useState('');
  const [zoomLabel, setZoomLabel] = useState('1:14');

  const dirtyRef = useRef(true);
  const markDirty = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  const flyTo = useCallback((x: number, z: number, targetBpp: number, duration = 420) => {
    const c = camRef.current;
    flyRef.current = {
      startX: c.cx,
      startZ: c.cz,
      startBpp: c.blocksPerPx,
      targetX: x,
      targetZ: z,
      targetBpp: Math.max(0.25, Math.min(260, targetBpp)),
      startTime: performance.now(),
      duration,
    };
    dirtyRef.current = true;
  }, []);

  // Respond to external camera fly commands (e.g. clicking portal in sidebar)
  useEffect(() => {
    if (!cameraCommand) return;
    flyTo(cameraCommand.x, cameraCommand.z, cameraCommand.blocksPerPx);
  }, [cameraCommand, flyTo]);

  // Clear tile cache and stale cursor HUD when seed, version, or border setting changes
  useEffect(() => {
    tileCacheRef.current.clear();
    setCursorBiome(null);
    setCursorCoords(null);
    markDirty();
  }, [seed, mcVersion, layers.borders, markDirty]);

  // Mark dirty when visual state changes
  useEffect(() => {
    markDirty();
  }, [analysis, selectedPortalId, hoveredPortalId, layers, markDirty]);

  // Throttled biome lookup under cursor
  const biomeAbortRef = useRef<AbortController | null>(null);
  const biomeTimerRef = useRef<number | null>(null);

  const scheduleBiomeLookup = useCallback(
    (wx: number, wz: number) => {
      if (biomeTimerRef.current !== null) {
        window.clearTimeout(biomeTimerRef.current);
      }
      biomeTimerRef.current = window.setTimeout(async () => {
        biomeAbortRef.current?.abort();
        const ctrl = new AbortController();
        biomeAbortRef.current = ctrl;
        try {
          const data = await fetchBiomeAt(seed, mcVersion, wx, wz, ctrl.signal);
          setCursorBiome(data);
        } catch {
          // Aborted or transient error
        }
      }, 65);
    },
    [seed, mcVersion]
  );

  // Tile fetcher helper
  const getOrLoadTile = useCallback(
    (
      curSeed: string,
      curMc: McVersion,
      scale: number,
      tx: number,
      tz: number,
      borders: boolean
    ): TileEntry => {
      const key = `${curSeed}|${curMc}|${scale}|${tx}|${tz}|${borders ? 1 : 0}`;
      const cache = tileCacheRef.current;
      const existing = cache.get(key);
      if (existing) return existing;

      // Evict oldest tiles if cache grows too large
      if (cache.size > 420) {
        const firstKey = cache.keys().next().value;
        if (firstKey !== undefined) cache.delete(firstKey);
      }

      const img = new Image();
      const entry: TileEntry = { img, loaded: false, error: false };
      cache.set(key, entry);

      img.onload = () => {
        entry.loaded = true;
        dirtyRef.current = true;
      };
      img.onerror = () => {
        entry.error = true;
      };
      img.src = tileUrl(curSeed, curMc, scale, tx, tz, borders, TILE_SIZE);
      return entry;
    },
    []
  );

  // Main Canvas render loop
  useEffect(() => {
    let rafId = 0;

    const resize = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      dirtyRef.current = true;
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (containerRef.current) ro.observe(containerRef.current);

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);

      const {
        seed: curSeed,
        mcVersion: curMc,
        analysis: curAnalysis,
        selectedPortalId: selId,
        hoveredPortalId: hovId,
        layers: curLayers,
      } = propsRef.current;

      // Advance fly-to camera animation
      let animating = false;
      if (flyRef.current) {
        const f = flyRef.current;
        const t = Math.min(1, (now - f.startTime) / f.duration);
        const ease = 1 - Math.pow(1 - t, 3);
        camRef.current.cx = f.startX + (f.targetX - f.startX) * ease;
        camRef.current.cz = f.startZ + (f.targetZ - f.startZ) * ease;
        // Logarithmic zoom interpolation feels completely natural
        const logStart = Math.log(f.startBpp);
        const logEnd = Math.log(f.targetBpp);
        camRef.current.blocksPerPx = Math.exp(logStart + (logEnd - logStart) * ease);
        dirtyRef.current = true;
        animating = true;
        if (t >= 1) {
          flyRef.current = null;
          setZoomLabel(
            camRef.current.blocksPerPx >= 1
              ? `1:${Math.round(camRef.current.blocksPerPx)}`
              : `${(1 / camRef.current.blocksPerPx).toFixed(1)}x`
          );
        }
      }

      // Keep subtle pulse alive if a portal is selected or a 12-eye pre-lit portal exists
      const hasPulse =
        selId !== null || (curAnalysis?.summary.pre_lit_count ?? 0) > 0;

      if (!dirtyRef.current && !animating && !hasPulse) {
        return;
      }
      dirtyRef.current = false;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      const cam = camRef.current;
      const bpp = cam.blocksPerPx;

      const worldToScreenX = (wx: number) => (wx - cam.cx) / bpp + w / 2;
      const worldToScreenY = (wz: number) => (wz - cam.cz) / bpp + h / 2;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background
      ctx.fillStyle = '#090d13';
      ctx.fillRect(0, 0, w, h);

      // 1. Draw Biome Tiles
      const scale = chooseScale(bpp);
      const tileBlocks = TILE_SIZE * scale;
      const minWorldX = cam.cx - (w / 2) * bpp;
      const maxWorldX = cam.cx + (w / 2) * bpp;
      const minWorldZ = cam.cz - (h / 2) * bpp;
      const maxWorldZ = cam.cz + (h / 2) * bpp;

      const tx0 = Math.floor(minWorldX / tileBlocks);
      const tx1 = Math.floor(maxWorldX / tileBlocks);
      const tz0 = Math.floor(minWorldZ / tileBlocks);
      const tz1 = Math.floor(maxWorldZ / tileBlocks);

      ctx.imageSmoothingEnabled = bpp > scale * 0.85;

      // Find coarser fallback scale if available in cache
      const scaleIdx = SCALES.indexOf(scale as (typeof SCALES)[number]);
      const coarseScale =
        scaleIdx < SCALES.length - 1 ? SCALES[scaleIdx + 1] : null;

      for (let tz = tz0; tz <= tz1; tz++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const sx = worldToScreenX(tx * tileBlocks);
          const sy = worldToScreenY(tz * tileBlocks);
          const sw = tileBlocks / bpp;
          const sh = tileBlocks / bpp;

          const tile = getOrLoadTile(curSeed, curMc, scale, tx, tz, curLayers.borders);
          if (tile.loaded) {
            // Overlap by 0.5px to prevent fractional subpixel hairline seams
            ctx.drawImage(tile.img, sx, sy, sw + 0.5, sh + 0.5);
          } else if (coarseScale !== null) {
            // Try drawing cached parent tile slice while sharp tile streams in
            const ratio = coarseScale / scale;
            const ptx = Math.floor(tx / ratio);
            const ptz = Math.floor(tz / ratio);
            const pKey = `${curSeed}|${curMc}|${coarseScale}|${ptx}|${ptz}|${curLayers.borders ? 1 : 0}`;
            const parent = tileCacheRef.current.get(pKey);
            if (parent?.loaded) {
              const subX = ((tx % ratio) + ratio) % ratio;
              const subZ = ((tz % ratio) + ratio) % ratio;
              const srcSize = TILE_SIZE / ratio;
              ctx.drawImage(
                parent.img,
                subX * srcSize,
                subZ * srcSize,
                srcSize,
                srcSize,
                sx,
                sy,
                sw + 0.5,
                sh + 0.5
              );
            }
          }
        }
      }

      // 2. Coordinate Grid
      if (curLayers.grid) {
        const step = chooseGridStep(bpp);
        const gx0 = Math.floor(minWorldX / step) * step;
        const gz0 = Math.floor(minWorldZ / step) * step;

        ctx.lineWidth = 1;
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textBaseline = 'top';

        for (let wx = gx0; wx <= maxWorldX; wx += step) {
          const sx = Math.round(worldToScreenX(wx)) + 0.5;
          ctx.strokeStyle =
            wx === 0 ? 'rgba(255, 255, 255, 0.28)' : 'rgba(15, 23, 42, 0.35)';
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
          ctx.stroke();

          if (sx > 295 && sx < w - 340) {
            ctx.fillStyle = 'rgba(10, 14, 20, 0.72)';
            const label = String(wx);
            const tw = ctx.measureText(label).width;
            ctx.fillRect(sx - tw / 2 - 4, 6, tw + 8, 15);
            ctx.fillStyle = wx === 0 ? '#99f6e4' : 'rgba(226, 232, 240, 0.8)';
            ctx.textAlign = 'center';
            ctx.fillText(label, sx, 8);
          }
        }

        ctx.textAlign = 'left';
        for (let wz = gz0; wz <= maxWorldZ; wz += step) {
          const sy = Math.round(worldToScreenY(wz)) + 0.5;
          ctx.strokeStyle =
            wz === 0 ? 'rgba(255, 255, 255, 0.28)' : 'rgba(15, 23, 42, 0.35)';
          ctx.beginPath();
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
          ctx.stroke();

          if (sy > 28 && sy < h - 56) {
            ctx.fillStyle = 'rgba(10, 14, 20, 0.72)';
            const label = String(wz);
            const tw = ctx.measureText(label).width;
            ctx.fillRect(6, sy - 7, tw + 8, 15);
            ctx.fillStyle = wz === 0 ? '#99f6e4' : 'rgba(226, 232, 240, 0.8)';
            ctx.fillText(label, 10, sy - 5);
          }
        }
      }

      // 3. Stronghold Concentric Rings (Rings 1..8)
      if (curLayers.rings) {
        const ox = worldToScreenX(0);
        const oy = worldToScreenY(0);

        for (const r of STRONGHOLD_RINGS) {
          const innerPx = r.minR / bpp;
          const outerPx = r.maxR / bpp;
          const midPx = r.midR / bpp;

          if (outerPx < 8) continue;

          // Subtle band fill
          ctx.save();
          ctx.beginPath();
          ctx.arc(ox, oy, outerPx, 0, Math.PI * 2);
          ctx.arc(ox, oy, innerPx, 0, Math.PI * 2, true);
          ctx.fillStyle =
            r.ring === 1
              ? 'rgba(45, 212, 191, 0.07)'
              : 'rgba(148, 163, 184, 0.035)';
          ctx.fill();

          // Dashed ring outlines
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = r.ring === 1 ? 1.25 : 1;
          ctx.strokeStyle =
            r.ring === 1
              ? 'rgba(45, 212, 191, 0.48)'
              : 'rgba(226, 232, 240, 0.24)';
          ctx.beginPath();
          ctx.arc(ox, oy, innerPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(ox, oy, outerPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Ring label at top of ring
          const ly = oy - midPx;
          if (ox > 20 && ox < w - 20 && ly > 20 && ly < h - 20 && outerPx - innerPx > 14) {
            ctx.font = '600 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const tag = `RING ${r.ring}`;
            const tw = ctx.measureText(tag).width;
            ctx.fillStyle = 'rgba(10, 14, 20, 0.78)';
            ctx.fillRect(ox - tw / 2 - 5, ly - 8, tw + 10, 16);
            ctx.fillStyle = r.ring === 1 ? '#5eead4' : '#cbd5e1';
            ctx.fillText(tag, ox, ly);
          }
          ctx.restore();
        }
      }

      // 4. World Spawn Marker
      if (curLayers.spawn && curAnalysis) {
        const sx = worldToScreenX(curAnalysis.spawn_x);
        const sy = worldToScreenY(curAnalysis.spawn_z);
        if (sx >= -30 && sx <= w + 30 && sy >= -30 && sy <= h + 30) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(sx, sy, 10, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#f8fafc';
          ctx.stroke();

          // Compass diamond
          ctx.fillStyle = '#34d399';
          ctx.beginPath();
          ctx.moveTo(sx, sy - 6);
          ctx.lineTo(sx + 5, sy);
          ctx.lineTo(sx, sy + 6);
          ctx.lineTo(sx - 5, sy);
          ctx.closePath();
          ctx.fill();

          ctx.font = '600 10px "Inter", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = 'rgba(10, 14, 20, 0.85)';
          ctx.fillRect(sx - 22, sy + 13, 44, 15);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText('SPAWN', sx, sy + 15);
          ctx.restore();
        }
      }

      // 5. End Portals (all 128 clickable markers)
      if (curLayers.portals && curAnalysis) {
        // Draw low-eye portals first, high-eye & selected/hovered portals on top!
        const drawOrder = [...curAnalysis.portals].sort((a, b) => {
          const aPri = a.id === selId ? 100 : a.id === hovId ? 90 : a.eye_count;
          const bPri = b.id === selId ? 100 : b.id === hovId ? 90 : b.eye_count;
          return aPri - bPri;
        });

        const pulsePhase = (Math.sin(now * 0.005) + 1) * 0.5;

        for (const p of drawOrder) {
          const sx = worldToScreenX(p.portal_x);
          const sy = worldToScreenY(p.portal_z);
          if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) continue;

          const isSelected = p.id === selId;
          const isHovered = p.id === hovId;
          const tier = eyeTierColor(p.eye_count, p.pre_lit);

          const baseRadius =
            p.pre_lit || p.eye_count >= 12
              ? 10
              : p.eye_count >= 6
              ? 8.5
              : p.eye_count >= 4
              ? 7.5
              : p.eye_count >= 2
              ? 6.2
              : 5;
          const radius = baseRadius + (isSelected ? 3 : isHovered ? 2 : 0);

          ctx.save();

          // Animated selection or 12-eye mythic halo
          if (isSelected || p.pre_lit || p.eye_count >= 12) {
            const haloR = radius + 5 + pulsePhase * 7;
            ctx.beginPath();
            ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
            ctx.strokeStyle = isSelected
              ? `rgba(45, 212, 191, ${0.85 - pulsePhase * 0.5})`
              : `rgba(251, 191, 36, ${0.9 - pulsePhase * 0.55})`;
            ctx.lineWidth = 2.2;
            ctx.stroke();
          }

          // Soft glow for >= 4 eyes or hovered/selected
          if (p.eye_count >= 4 || isSelected || isHovered) {
            ctx.shadowColor = tier.glow;
            ctx.shadowBlur = isSelected ? 18 : 12;
          }

          // Dark outer backing circle
          ctx.beginPath();
          ctx.arc(sx, sy, radius + 1.8, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(9, 13, 19, 0.92)';
          ctx.fill();

          // Colored inner orb
          ctx.beginPath();
          ctx.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx.fillStyle = tier.fill;
          ctx.fill();
          ctx.lineWidth = isSelected ? 2.2 : 1.3;
          ctx.strokeStyle = isSelected ? '#ffffff' : tier.stroke;
          ctx.stroke();

          ctx.shadowBlur = 0;

          // Ender Eye vertical slit pupil inside larger markers
          if (radius >= 6.5) {
            ctx.fillStyle = '#071314';
            ctx.beginPath();
            ctx.ellipse(sx, sy, radius * 0.22, radius * 0.58, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          // Eye count badge pill
          const showLabel =
            isSelected ||
            isHovered ||
            p.pre_lit ||
            p.eye_count >= 4 ||
            (curLayers.portalLabels && (p.eye_count >= 2 || bpp <= 18));

          if (showLabel) {
            const label = p.pre_lit ? `${p.eye_count} ★` : String(p.eye_count);
            ctx.font = '700 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const tw = ctx.measureText(label).width;
            const bw = Math.max(18, tw + 8);
            const bx = sx - bw / 2;
            const by = sy - radius - 18;

            ctx.fillStyle = isSelected
              ? 'rgba(13, 148, 136, 0.95)'
              : p.pre_lit
              ? 'rgba(180, 83, 9, 0.95)'
              : 'rgba(11, 16, 24, 0.88)';
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, 14, 4);
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = isSelected
              ? '#99f6e4'
              : p.pre_lit
              ? '#fcd34d'
              : 'rgba(148, 163, 184, 0.35)';
            ctx.stroke();

            ctx.fillStyle = isSelected || p.pre_lit ? '#ffffff' : '#e2e8f0';
            ctx.fillText(label, sx, by + 7.5);
          }

          ctx.restore();
        }
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [getOrLoadTile]);

  // Hit-test portal under screen pixel
  const findPortalAtScreen = useCallback((clientX: number, clientY: number): PortalInfo | null => {
    const canvas = canvasRef.current;
    const curAnalysis = propsRef.current.analysis;
    if (!canvas || !curAnalysis || !propsRef.current.layers.portals) return null;

    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const cam = camRef.current;

    // Check highest-eye / selected portals first
    const ordered = [...curAnalysis.portals].sort((a, b) => {
      const aPri = a.id === propsRef.current.selectedPortalId ? 100 : a.eye_count;
      const bPri = b.id === propsRef.current.selectedPortalId ? 100 : b.eye_count;
      return bPri - aPri;
    });

    for (const p of ordered) {
      const sx = (p.portal_x - cam.cx) / cam.blocksPerPx + w / 2;
      const sy = (p.portal_z - cam.cz) / cam.blocksPerPx + h / 2;
      const dx = mx - sx;
      const dy = my - sy;
      if (dx * dx + dy * dy <= 16 * 16) {
        return p;
      }
    }
    return null;
  }, []);

  // Mouse handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    flyRef.current = null;
    dragRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      camStartX: camRef.current.cx,
      camStartZ: camRef.current.cz,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (dragRef.current.dragging) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        dragRef.current.moved = true;
      }
      camRef.current.cx = dragRef.current.camStartX - dx * camRef.current.blocksPerPx;
      camRef.current.cz = dragRef.current.camStartZ - dy * camRef.current.blocksPerPx;
      dirtyRef.current = true;
      setMapHoverPortal(null);
      return;
    }

    const wx = Math.round(camRef.current.cx + (mx - rect.width / 2) * camRef.current.blocksPerPx);
    const wz = Math.round(camRef.current.cz + (my - rect.height / 2) * camRef.current.blocksPerPx);
    setCursorCoords({ x: wx, z: wz });
    scheduleBiomeLookup(wx, wz);

    const hit = findPortalAtScreen(e.clientX, e.clientY);
    if (hit) {
      onHoverPortal(hit.id);
      setMapHoverPortal({ portal: hit, screenX: mx, screenY: my });
    } else {
      if (hoveredPortalId !== null) onHoverPortal(null);
      setMapHoverPortal(null);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasClick = dragRef.current.dragging && !dragRef.current.moved;
    dragRef.current.dragging = false;

    if (wasClick) {
      const hit = findPortalAtScreen(e.clientX, e.clientY);
      if (hit) {
        onSelectPortal(hit);
      }
    }
  };

  const handleMouseLeave = () => {
    dragRef.current.dragging = false;
    setMapHoverPortal(null);
    onHoverPortal(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    flyRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const cam = camRef.current;
    const worldBeforeX = cam.cx + (mx - rect.width / 2) * cam.blocksPerPx;
    const worldBeforeZ = cam.cz + (my - rect.height / 2) * cam.blocksPerPx;

    const zoomFactor = e.deltaY > 0 ? 1.2 : 1 / 1.2;
    const nextBpp = Math.max(0.25, Math.min(260, cam.blocksPerPx * zoomFactor));
    cam.blocksPerPx = nextBpp;
    cam.cx = worldBeforeX - (mx - rect.width / 2) * nextBpp;
    cam.cz = worldBeforeZ - (my - rect.height / 2) * nextBpp;
    dirtyRef.current = true;
    setZoomLabel(nextBpp >= 1 ? `1:${Math.round(nextBpp)}` : `${(1 / nextBpp).toFixed(1)}x`);
  };

  const zoomStep = (factor: number) => {
    const c = camRef.current;
    flyTo(c.cx, c.cz, c.blocksPerPx * factor, 200);
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const x = Number(jumpX);
    const z = Number(jumpZ);
    if (!Number.isNaN(x) && !Number.isNaN(z)) {
      flyTo(x, z, Math.min(camRef.current.blocksPerPx, 6));
      setJumpOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 h-full overflow-hidden bg-[#090d13] select-none">
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onWheel={handleWheel}
        className={`block w-full h-full ${
          mapHoverPortal ? 'cursor-pointer' : dragRef.current.dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      />

      {/* Hover Tooltip on Map Portal */}
      {mapHoverPortal && (
        <div
          className="pointer-events-none absolute z-30 px-2.5 py-2 rounded-xl bg-[#0c121b]/95 border border-slate-700/90 shadow-xl backdrop-blur-md text-xs whitespace-nowrap"
          style={{
            left: Math.min(
              (containerRef.current?.clientWidth ?? 800) - 210,
              mapHoverPortal.screenX + 16
            ),
            top: Math.max(12, mapHoverPortal.screenY - 58),
          }}
        >
          <div className="flex items-center gap-2">
            <span
              className={`px-1.5 py-0.5 rounded font-mono font-bold text-[11px] border ${
                eyeTierColor(mapHoverPortal.portal.eye_count, mapHoverPortal.portal.pre_lit)
                  .badgeClass
              }`}
            >
              {mapHoverPortal.portal.eye_count}/12 Eyes
            </span>
            <span className="font-mono text-[11px] text-slate-300">
              Ring {mapHoverPortal.portal.ring} · #{mapHoverPortal.portal.stronghold_index}
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-200 mt-1">
            ({mapHoverPortal.portal.portal_x}, {mapHoverPortal.portal.portal_y},{' '}
            {mapHoverPortal.portal.portal_z})
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: mapHoverPortal.portal.biome_color }}
            />
            <span>{mapHoverPortal.portal.biome_name}</span>
            <span className="text-teal-400 ml-1">· Click to inspect</span>
          </div>
        </div>
      )}

      {/* Top-Right Floating Map Controls */}
      <div className="absolute top-3.5 right-3.5 z-20 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0d131d]/90 backdrop-blur-md border border-slate-700/80 shadow-lg">
          <button
            type="button"
            onClick={() => zoomStep(1 / 1.6)}
            title="Zoom In"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-200 flex items-center justify-center transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <span className="px-1.5 text-[11px] font-mono text-slate-400 min-w-[42px] text-center">
            {zoomLabel}
          </span>
          <button
            type="button"
            onClick={() => zoomStep(1.6)}
            title="Zoom Out"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-200 flex items-center justify-center transition cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <div className="w-px h-5 bg-slate-800 mx-0.5" />
          <button
            type="button"
            onClick={() =>
              analysis && flyTo(analysis.spawn_x, analysis.spawn_z, 8)
            }
            title="Center on World Spawn"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-emerald-300 flex items-center justify-center transition cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => flyTo(0, 0, 12)}
            title="Fit Ring 1 (Nearest 3 Strongholds)"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-teal-300 flex items-center justify-center transition cursor-pointer"
          >
            <CircleDot className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => flyTo(0, 0, 72)}
            title="Fit All 8 Stronghold Rings (128 Portals)"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-teal-300 flex items-center justify-center transition cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <div className="w-px h-5 bg-slate-800 mx-0.5" />
          <button
            type="button"
            onClick={() => {
              setJumpOpen((v) => !v);
              setLayersMenuOpen(false);
            }}
            title="Jump to X, Z coordinates"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              jumpOpen
                ? 'bg-teal-500/20 text-teal-300'
                : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Navigation2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setLayersMenuOpen((v) => !v);
              setJumpOpen(false);
            }}
            title="Map Layers"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              layersMenuOpen
                ? 'bg-teal-500/20 text-teal-300'
                : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
        </div>

        {/* Jump to Coords Popover */}
        {jumpOpen && (
          <form
            onSubmit={handleJumpSubmit}
            className="p-3 rounded-xl bg-[#0e141d]/95 backdrop-blur-md border border-slate-700/80 shadow-xl flex items-center gap-2"
          >
            <input
              type="number"
              value={jumpX}
              onChange={(e) => setJumpX(e.target.value)}
              placeholder="X"
              className="w-20 h-8 px-2 rounded-lg bg-[#131b26] border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-teal-400"
            />
            <input
              type="number"
              value={jumpZ}
              onChange={(e) => setJumpZ(e.target.value)}
              placeholder="Z"
              className="w-20 h-8 px-2 rounded-lg bg-[#131b26] border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-teal-400"
            />
            <button
              type="submit"
              className="h-8 px-3 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Jump
            </button>
          </form>
        )}

        {/* Layers Popover */}
        {layersMenuOpen && (
          <div className="w-52 p-2.5 rounded-xl bg-[#0e141d]/95 backdrop-blur-md border border-slate-700/80 shadow-xl space-y-1.5">
            <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Map Overlays
            </div>
            {(
              [
                ['portals', 'End Portals (128)'],
                ['portalLabels', 'Eye Count Labels'],
                ['rings', 'Stronghold Rings (1–8)'],
                ['grid', 'Coordinate Grid'],
                ['spawn', 'World Spawn'],
                ['borders', 'Biome Contours'],
              ] as [keyof MapLayers, string][]
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-slate-800/70 text-xs text-slate-200 cursor-pointer"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={() => onToggleLayer(key)}
                  className="accent-teal-400 cursor-pointer"
                />
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Top-Left Eye Tier Legend */}
      <div className="absolute top-3.5 left-3.5 z-20 hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#0d131d]/85 backdrop-blur-md border border-slate-800/90 text-[11px] text-slate-300 shadow-lg">
        <Eye className="w-3.5 h-3.5 text-teal-400" />
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400 ring-1 ring-amber-200" />
          <span>12 ★</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
          <span>6–11</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-teal-400" />
          <span>4–5</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-sky-400" />
          <span>2–3</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-slate-500" />
          <span>0–1</span>
        </span>
      </div>

      {/* Bottom-Left Live Coordinate & Biome HUD */}
      <div className="absolute bottom-3.5 left-3.5 z-20 px-3.5 py-2 rounded-xl bg-[#0d131d]/92 backdrop-blur-md border border-slate-700/80 shadow-lg flex items-center gap-3 text-xs font-mono">
        {cursorCoords ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 text-[10px]">XZ</span>
              <span className="text-slate-100 font-semibold min-w-[106px]">
                {cursorCoords.x}, {cursorCoords.z}
              </span>
            </div>
            <div className="w-px h-4 bg-slate-800" />
            <div className="hidden sm:flex items-center gap-1.5">
              <span className="text-rose-400/80 text-[10px]">NETHER</span>
              <span className="text-rose-200/90">
                {Math.floor(cursorCoords.x / 8)}, {Math.floor(cursorCoords.z / 8)}
              </span>
            </div>
            <div className="hidden sm:block w-px h-4 bg-slate-800" />
            <div className="hidden sm:flex items-center gap-1.5">
              <span className="text-slate-500 text-[10px]">CHUNK</span>
              <span className="text-slate-300">
                {cursorCoords.x >> 4}, {cursorCoords.z >> 4}
              </span>
            </div>
            {cursorBiome && (
              <>
                <div className="w-px h-4 bg-slate-800" />
                <div className="flex items-center gap-1.5 font-sans">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
                    style={{ backgroundColor: cursorBiome.biome_color }}
                  />
                  <span className="text-slate-100 font-medium text-xs max-w-[160px] truncate">
                    {cursorBiome.biome_name}
                  </span>
                </div>
              </>
            )}
          </>
        ) : (
          <span className="text-slate-400 font-sans text-xs">
            Move cursor over map to inspect coordinates &amp; biomes · Scroll to zoom · Drag to pan
          </span>
        )}
      </div>
    </div>
  );
};
