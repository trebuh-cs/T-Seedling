import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Plus,
  Minus,
  Layers,
  Home,
  Maximize2,
  CircleDot,
  Navigation2,
  Eye,
  Crosshair,
} from 'lucide-react';
import { fetchBiomeAt, fetchSlimeChunks, fetchStructures, tileUrl } from '../api';
import {
  eyeTierColor,
  STRUCTURE_CATALOG,
  STRUCTURE_META_MAP,
  type BiomePointResponse,
  type Dimension,
  type MapLayers,
  type McVersion,
  type PortalInfo,
  type SeedAnalysis,
  type StructureItem,
  type StructureKind,
  type TriangulationSolution,
  type TriangulationThrow,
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
  dimension: Dimension;
  analysis: SeedAnalysis | null;
  selectedPortalId: number | null;
  hoveredPortalId: number | null;
  cameraCommand: MapCameraCommand | null;
  layers: MapLayers;
  enabledStructures: StructureKind[];
  triangulatorOpen: boolean;
  triangulationThrows: TriangulationThrow[];
  triangulationSolution: TriangulationSolution | null;
  onToggleLayer: (key: keyof MapLayers) => void;
  onToggleStructure: (kind: StructureKind) => void;
  onSetDimensionStructures: (dim: Dimension, enabled: boolean) => void;
  onToggleTriangulator: () => void;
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
  dimension,
  analysis,
  selectedPortalId,
  hoveredPortalId,
  cameraCommand,
  layers,
  enabledStructures,
  triangulatorOpen,
  triangulationThrows,
  triangulationSolution,
  onToggleLayer,
  onToggleStructure,
  onSetDimensionStructures,
  onToggleTriangulator,
  onSelectPortal,
  onHoverPortal,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const camRef = useRef({
    cx: 0,
    cz: 0,
    blocksPerPx: 14,
  });

  const prevDimRef = useRef<Dimension>(dimension);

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

  const tileCacheRef = useRef<Map<string, TileEntry>>(new Map());
  const structuresRef = useRef<StructureItem[]>([]);
  const slimeChunksRef = useRef<[number, number][]>([]);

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

  const propsRef = useRef({
    seed,
    mcVersion,
    dimension,
    analysis,
    selectedPortalId,
    hoveredPortalId,
    layers,
    triangulationThrows,
    triangulationSolution,
  });
  propsRef.current = {
    seed,
    mcVersion,
    dimension,
    analysis,
    selectedPortalId,
    hoveredPortalId,
    layers,
    triangulationThrows,
    triangulationSolution,
  };

  const [cursorCoords, setCursorCoords] = useState<{ x: number; z: number } | null>(null);
  const [cursorBiome, setCursorBiome] = useState<BiomePointResponse | null>(null);
  const [mapHoverPortal, setMapHoverPortal] = useState<{
    portal: PortalInfo;
    screenX: number;
    screenY: number;
  } | null>(null);
  const [mapHoverStructure, setMapHoverStructure] = useState<{
    item: StructureItem;
    screenX: number;
    screenY: number;
  } | null>(null);
  const [copiedToast, setCopiedToast] = useState<string | null>(null);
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

  // Auto-sync 8:1 coordinates when toggling Overworld <-> Nether!
  useEffect(() => {
    const prev = prevDimRef.current;
    if (prev !== dimension) {
      flyRef.current = null;
      if (prev === 'overworld' && dimension === 'nether') {
        camRef.current.cx /= 8;
        camRef.current.cz /= 8;
        camRef.current.blocksPerPx = Math.max(0.5, camRef.current.blocksPerPx / 8);
      } else if (prev === 'nether' && dimension === 'overworld') {
        camRef.current.cx *= 8;
        camRef.current.cz *= 8;
        camRef.current.blocksPerPx = Math.min(260, camRef.current.blocksPerPx * 8);
      } else if (dimension === 'end') {
        camRef.current.cx = 0;
        camRef.current.cz = 0;
        camRef.current.blocksPerPx = 6;
      } else if (prev === 'end') {
        camRef.current.cx = 0;
        camRef.current.cz = 0;
        camRef.current.blocksPerPx = dimension === 'nether' ? 2.5 : 14;
      }
      prevDimRef.current = dimension;
      const bpp = camRef.current.blocksPerPx;
      setZoomLabel(bpp >= 1 ? `1:${Math.round(bpp)}` : `${(1 / bpp).toFixed(1)}x`);
      setCursorBiome(null);
      setCursorCoords(null);
      structuresRef.current = [];
      slimeChunksRef.current = [];
      dirtyRef.current = true;
    }
  }, [dimension]);

  useEffect(() => {
    if (!cameraCommand) return;
    flyTo(cameraCommand.x, cameraCommand.z, cameraCommand.blocksPerPx);
  }, [cameraCommand, flyTo]);

  useEffect(() => {
    tileCacheRef.current.clear();
    setCursorBiome(null);
    setCursorCoords(null);
    structuresRef.current = [];
    slimeChunksRef.current = [];
    markDirty();
  }, [seed, mcVersion, layers.borders, markDirty]);

  useEffect(() => {
    markDirty();
  }, [
    analysis,
    selectedPortalId,
    hoveredPortalId,
    layers,
    dimension,
    triangulationThrows,
    triangulationSolution,
    markDirty,
  ]);

  // Debounced viewport structures & slime chunks fetcher
  const structAbortRef = useRef<AbortController | null>(null);
  const structTimerRef = useRef<number | null>(null);
  const dimEnabledStructures = useMemo(
    () => enabledStructures.filter((k) => STRUCTURE_META_MAP[k]?.dim === dimension),
    [enabledStructures, dimension]
  );

  const scheduleViewportOverlays = useCallback(() => {
    if (structTimerRef.current !== null) {
      window.clearTimeout(structTimerRef.current);
    }
    structTimerRef.current = window.setTimeout(async () => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const cam = camRef.current;
      const pad = 128 * cam.blocksPerPx;
      const minX = cam.cx - (rect.width / 2) * cam.blocksPerPx - pad;
      const maxX = cam.cx + (rect.width / 2) * cam.blocksPerPx + pad;
      const minZ = cam.cz - (rect.height / 2) * cam.blocksPerPx - pad;
      const maxZ = cam.cz + (rect.height / 2) * cam.blocksPerPx + pad;

      structAbortRef.current?.abort();
      const ctrl = new AbortController();
      structAbortRef.current = ctrl;

      try {
        if (dimEnabledStructures.length > 0 && cam.blocksPerPx <= 48) {
          const list = await fetchStructures(
            seed,
            mcVersion,
            dimension,
            minX,
            minZ,
            maxX,
            maxZ,
            dimEnabledStructures,
            ctrl.signal
          );
          structuresRef.current = list;
        } else {
          structuresRef.current = [];
        }

        if (dimension === 'overworld' && layers.slimeChunks && cam.blocksPerPx <= 4.5) {
          const cx0 = Math.floor(minX / 16);
          const cx1 = Math.ceil(maxX / 16);
          const cz0 = Math.floor(minZ / 16);
          const cz1 = Math.ceil(maxZ / 16);
          const chunks = await fetchSlimeChunks(seed, cx0, cz0, cx1, cz1, ctrl.signal);
          slimeChunksRef.current = chunks;
        } else {
          slimeChunksRef.current = [];
        }

        dirtyRef.current = true;
      } catch {
        // aborted
      }
    }, 120);
  }, [seed, mcVersion, dimension, dimEnabledStructures, layers.slimeChunks]);

  useEffect(() => {
    scheduleViewportOverlays();
  }, [scheduleViewportOverlays, cameraCommand]);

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
          const data = await fetchBiomeAt(seed, mcVersion, dimension, wx, wz, ctrl.signal);
          setCursorBiome(data);
        } catch {
          // aborted
        }
      }, 65);
    },
    [seed, mcVersion, dimension]
  );

  const getOrLoadTile = useCallback(
    (
      curSeed: string,
      curMc: McVersion,
      curDim: Dimension,
      scale: number,
      tx: number,
      tz: number,
      borders: boolean
    ): TileEntry => {
      const key = `${curSeed}|${curMc}|${curDim}|${scale}|${tx}|${tz}|${borders ? 1 : 0}`;
      const cache = tileCacheRef.current;
      const existing = cache.get(key);
      if (existing) return existing;

      if (cache.size > 480) {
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
      img.src = tileUrl(curSeed, curMc, curDim, scale, tx, tz, borders, TILE_SIZE);
      return entry;
    },
    []
  );

  // Main Canvas Render Loop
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
        dimension: curDim,
        analysis: curAnalysis,
        selectedPortalId: selId,
        hoveredPortalId: hovId,
        layers: curLayers,
        triangulationThrows: curThrows,
        triangulationSolution: curSol,
      } = propsRef.current;

      let animating = false;
      if (flyRef.current) {
        const f = flyRef.current;
        const t = Math.min(1, (now - f.startTime) / f.duration);
        const ease = 1 - Math.pow(1 - t, 3);
        camRef.current.cx = f.startX + (f.targetX - f.startX) * ease;
        camRef.current.cz = f.startZ + (f.targetZ - f.startZ) * ease;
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
          scheduleViewportOverlays();
        }
      }

      const hasPulse =
        selId !== null || (curDim === 'overworld' && (curAnalysis?.summary.pre_lit_count ?? 0) > 0);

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

      ctx.fillStyle = curDim === 'nether' ? '#13090a' : curDim === 'end' ? '#0d0914' : '#090d13';
      ctx.fillRect(0, 0, w, h);

      // 1. Biome Tiles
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

      const scaleIdx = SCALES.indexOf(scale as (typeof SCALES)[number]);
      const coarseScale = scaleIdx < SCALES.length - 1 ? SCALES[scaleIdx + 1] : null;

      for (let tz = tz0; tz <= tz1; tz++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const sx = worldToScreenX(tx * tileBlocks);
          const sy = worldToScreenY(tz * tileBlocks);
          const sw = tileBlocks / bpp;
          const sh = tileBlocks / bpp;

          const tile = getOrLoadTile(curSeed, curMc, curDim, scale, tx, tz, curLayers.borders);
          if (tile.loaded) {
            ctx.drawImage(tile.img, sx, sy, sw + 0.5, sh + 0.5);
          } else if (coarseScale !== null) {
            const ratio = coarseScale / scale;
            const ptx = Math.floor(tx / ratio);
            const ptz = Math.floor(tz / ratio);
            const pKey = `${curSeed}|${curMc}|${curDim}|${coarseScale}|${ptx}|${ptz}|${
              curLayers.borders ? 1 : 0
            }`;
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

      // 1b. Slime Chunks (Overworld zoomed-in)
      if (curDim === 'overworld' && curLayers.slimeChunks && slimeChunksRef.current.length > 0) {
        const chunkPx = 16 / bpp;
        ctx.fillStyle = 'rgba(74, 222, 128, 0.28)';
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.55)';
        ctx.lineWidth = 1;
        for (const [cx, cz] of slimeChunksRef.current) {
          const sx = worldToScreenX(cx * 16);
          const sy = worldToScreenY(cz * 16);
          ctx.fillRect(sx, sy, chunkPx, chunkPx);
          if (chunkPx >= 8) {
            ctx.strokeRect(sx + 0.5, sy + 0.5, chunkPx - 1, chunkPx - 1);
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

          if (sx > 295 && sx < w - 385) {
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

      // 3. Stronghold Concentric Rings (Overworld OR 1/8 scale in Nether!)
      if (curLayers.rings && (curDim === 'overworld' || (curDim === 'nether' && curLayers.netherLinkedPortals))) {
        const ox = worldToScreenX(0);
        const oy = worldToScreenY(0);
        const div = curDim === 'nether' ? 8 : 1;

        for (const r of STRONGHOLD_RINGS) {
          const innerPx = r.minR / div / bpp;
          const outerPx = r.maxR / div / bpp;
          const midPx = r.midR / div / bpp;
          if (outerPx < 8) continue;

          ctx.save();
          ctx.beginPath();
          ctx.arc(ox, oy, outerPx, 0, Math.PI * 2);
          ctx.arc(ox, oy, innerPx, 0, Math.PI * 2, true);
          ctx.fillStyle =
            r.ring === 1 ? 'rgba(45, 212, 191, 0.06)' : 'rgba(148, 163, 184, 0.03)';
          ctx.fill();

          ctx.setLineDash([5, 5]);
          ctx.lineWidth = r.ring === 1 ? 1.25 : 1;
          ctx.strokeStyle =
            r.ring === 1 ? 'rgba(45, 212, 191, 0.48)' : 'rgba(226, 232, 240, 0.22)';
          ctx.beginPath();
          ctx.arc(ox, oy, innerPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(ox, oy, outerPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          const ly = oy - midPx;
          if (ox > 20 && ox < w - 20 && ly > 20 && ly < h - 20 && outerPx - innerPx > 14) {
            ctx.font = '600 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const tag = curDim === 'nether' ? `R${r.ring} (÷8)` : `RING ${r.ring}`;
            const tw = ctx.measureText(tag).width;
            ctx.fillStyle = 'rgba(10, 14, 20, 0.78)';
            ctx.fillRect(ox - tw / 2 - 5, ly - 8, tw + 10, 16);
            ctx.fillStyle = r.ring === 1 ? '#5eead4' : '#cbd5e1';
            ctx.fillText(tag, ox, ly);
          }
          ctx.restore();
        }
      }

      // 4. Multi-Structure Pins (Overworld / Nether / End)
      if (structuresRef.current.length > 0) {
        ctx.save();
        ctx.font = '700 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const item of structuresRef.current) {
          const sx = worldToScreenX(item.x);
          const sy = worldToScreenY(item.z);
          if (sx < -24 || sx > w + 24 || sy < -24 || sy > h + 24) continue;
          const meta = STRUCTURE_META_MAP[item.kind];
          if (!meta) continue;

          const isShip = item.has_ship;
          const bw = isShip ? 26 : 20;
          const bh = 16;

          ctx.fillStyle = 'rgba(9, 13, 19, 0.9)';
          ctx.beginPath();
          ctx.roundRect(sx - bw / 2 - 1, sy - bh / 2 - 1, bw + 2, bh + 2, 5);
          ctx.fill();

          ctx.fillStyle = isShip ? '#fbbf24' : meta.color;
          ctx.beginPath();
          ctx.roundRect(sx - bw / 2, sy - bh / 2, bw, bh, 4);
          ctx.fill();

          ctx.fillStyle = '#090d13';
          ctx.fillText(isShip ? 'EC★' : meta.short, sx, sy + 0.5);
        }
        ctx.restore();
      }

      // 5. World Spawn Marker (Overworld, or ÷8 in Nether)
      if (curLayers.spawn && curAnalysis && curDim !== 'end') {
        const div = curDim === 'nether' ? 8 : 1;
        const sx = worldToScreenX(curAnalysis.spawn_x / div);
        const sy = worldToScreenY(curAnalysis.spawn_z / div);
        if (sx >= -30 && sx <= w + 30 && sy >= -30 && sy <= h + 30) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(sx, sy, 9, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#f8fafc';
          ctx.stroke();

          ctx.fillStyle = '#34d399';
          ctx.beginPath();
          ctx.moveTo(sx, sy - 5.5);
          ctx.lineTo(sx + 4.5, sy);
          ctx.lineTo(sx, sy + 5.5);
          ctx.lineTo(sx - 4.5, sy);
          ctx.closePath();
          ctx.fill();

          ctx.font = '600 9px "Inter", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = 'rgba(10, 14, 20, 0.85)';
          ctx.fillRect(sx - 22, sy + 11, 44, 14);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(curDim === 'nether' ? '0/SPAWN' : 'SPAWN', sx, sy + 13);
          ctx.restore();
        }
      }

      // 6. Eye-of-Ender Triangulation Rays (Overworld)
      if (curDim === 'overworld' && curThrows.length > 0) {
        ctx.save();
        for (let i = 0; i < curThrows.length; i++) {
          const t = curThrows[i];
          const rad = (t.yaw * Math.PI) / 180;
          const dx = -Math.sin(rad);
          const dz = Math.cos(rad);
          const rayLen = 8000;
          const x0 = worldToScreenX(t.x);
          const y0 = worldToScreenY(t.z);
          const x1 = worldToScreenX(t.x + dx * rayLen);
          const y1 = worldToScreenY(t.z + dz * rayLen);

          ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
          ctx.lineWidth = 2;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#22d3ee';
          ctx.strokeStyle = '#090d13';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x0, y0, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        if (curSol) {
          const tx = worldToScreenX(curSol.stairX);
          const ty = worldToScreenY(curSol.stairZ);
          ctx.strokeStyle = '#f43f5e';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(tx, ty, 13, 0, Math.PI * 2);
          ctx.moveTo(tx - 18, ty);
          ctx.lineTo(tx + 18, ty);
          ctx.moveTo(tx, ty - 18);
          ctx.lineTo(tx, ty + 18);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7. End Portals (Overworld OR Linked ÷8 in Nether!)
      const showPortalsHere =
        curAnalysis &&
        ((curDim === 'overworld' && curLayers.portals) ||
          (curDim === 'nether' && curLayers.netherLinkedPortals));

      if (showPortalsHere && curAnalysis) {
        const drawOrder = [...curAnalysis.portals].sort((a, b) => {
          const aPri = a.id === selId ? 100 : a.id === hovId ? 90 : a.eye_count;
          const bPri = b.id === selId ? 100 : b.id === hovId ? 90 : b.eye_count;
          return aPri - bPri;
        });

        const pulsePhase = (Math.sin(now * 0.005) + 1) * 0.5;

        for (const p of drawOrder) {
          const px = curDim === 'nether' ? p.nether_x : p.portal_x;
          const pz = curDim === 'nether' ? p.nether_z : p.portal_z;
          const sx = worldToScreenX(px);
          const sy = worldToScreenY(pz);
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

          if (p.eye_count >= 4 || isSelected || isHovered) {
            ctx.shadowColor = tier.glow;
            ctx.shadowBlur = isSelected ? 18 : 12;
          }

          ctx.beginPath();
          ctx.arc(sx, sy, radius + 1.8, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(9, 13, 19, 0.92)';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx.fillStyle = tier.fill;
          ctx.fill();
          ctx.lineWidth = isSelected ? 2.2 : 1.3;
          ctx.strokeStyle = isSelected ? '#ffffff' : tier.stroke;
          ctx.stroke();

          ctx.shadowBlur = 0;

          if (radius >= 6.5) {
            ctx.fillStyle = '#071314';
            ctx.beginPath();
            ctx.ellipse(sx, sy, radius * 0.22, radius * 0.58, 0, 0, Math.PI * 2);
            ctx.fill();
          }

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
  }, [getOrLoadTile, scheduleViewportOverlays]);

  const findPortalAtScreen = useCallback((clientX: number, clientY: number): PortalInfo | null => {
    const canvas = canvasRef.current;
    const { analysis: curAnalysis, dimension: curDim, layers: curLayers, selectedPortalId: selId } =
      propsRef.current;
    if (!canvas || !curAnalysis) return null;
    if (curDim === 'end') return null;
    if (curDim === 'overworld' && !curLayers.portals) return null;
    if (curDim === 'nether' && !curLayers.netherLinkedPortals) return null;

    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const cam = camRef.current;

    const ordered = [...curAnalysis.portals].sort((a, b) => {
      const aPri = a.id === selId ? 100 : a.eye_count;
      const bPri = b.id === selId ? 100 : b.eye_count;
      return bPri - aPri;
    });

    for (const p of ordered) {
      const px = curDim === 'nether' ? p.nether_x : p.portal_x;
      const pz = curDim === 'nether' ? p.nether_z : p.portal_z;
      const sx = (px - cam.cx) / cam.blocksPerPx + rect.width / 2;
      const sy = (pz - cam.cz) / cam.blocksPerPx + rect.height / 2;
      const dx = mx - sx;
      const dy = my - sy;
      if (dx * dx + dy * dy <= 16 * 16) return p;
    }
    return null;
  }, []);

  const findStructureAtScreen = useCallback(
    (clientX: number, clientY: number): StructureItem | null => {
      const canvas = canvasRef.current;
      if (!canvas || structuresRef.current.length === 0) return null;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const cam = camRef.current;

      for (const s of structuresRef.current) {
        const sx = (s.x - cam.cx) / cam.blocksPerPx + rect.width / 2;
        const sy = (s.z - cam.cz) / cam.blocksPerPx + rect.height / 2;
        if (Math.abs(mx - sx) <= 14 && Math.abs(my - sy) <= 10) {
          return s;
        }
      }
      return null;
    },
    []
  );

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
      setMapHoverStructure(null);
      return;
    }

    const wx = Math.round(camRef.current.cx + (mx - rect.width / 2) * camRef.current.blocksPerPx);
    const wz = Math.round(camRef.current.cz + (my - rect.height / 2) * camRef.current.blocksPerPx);
    setCursorCoords({ x: wx, z: wz });
    scheduleBiomeLookup(wx, wz);

    const hitPortal = findPortalAtScreen(e.clientX, e.clientY);
    if (hitPortal) {
      onHoverPortal(hitPortal.id);
      setMapHoverPortal({ portal: hitPortal, screenX: mx, screenY: my });
      setMapHoverStructure(null);
      return;
    }
    if (hoveredPortalId !== null) onHoverPortal(null);
    setMapHoverPortal(null);

    const hitStruct = findStructureAtScreen(e.clientX, e.clientY);
    if (hitStruct) {
      setMapHoverStructure({ item: hitStruct, screenX: mx, screenY: my });
    } else {
      setMapHoverStructure(null);
    }
  };

  const handleMouseUp = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasClick = dragRef.current.dragging && !dragRef.current.moved;
    const wasDrag = dragRef.current.dragging && dragRef.current.moved;
    dragRef.current.dragging = false;

    if (wasDrag) {
      scheduleViewportOverlays();
      return;
    }

    if (wasClick) {
      const hitPortal = findPortalAtScreen(e.clientX, e.clientY);
      if (hitPortal) {
        onSelectPortal(hitPortal);
        return;
      }
      const hitStruct = findStructureAtScreen(e.clientX, e.clientY);
      if (hitStruct) {
        const cmd = `/tp @s ${hitStruct.x} ~ ${hitStruct.z}`;
        try {
          await navigator.clipboard.writeText(cmd);
          setCopiedToast(`Copied ${hitStruct.label}: ${cmd}`);
          setTimeout(() => setCopiedToast(null), 1800);
        } catch {
          // ignore
        }
      }
    }
  };

  const handleMouseLeave = () => {
    dragRef.current.dragging = false;
    setMapHoverPortal(null);
    setMapHoverStructure(null);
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
    scheduleViewportOverlays();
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

  const dimStructuresCatalog = useMemo(
    () => STRUCTURE_CATALOG.filter((s) => s.dim === dimension),
    [dimension]
  );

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
          mapHoverPortal || mapHoverStructure
            ? 'cursor-pointer'
            : dragRef.current.dragging
            ? 'cursor-grabbing'
            : 'cursor-grab'
        }`}
      />

      {/* Copied Toast */}
      {copiedToast && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 px-3 py-1.5 rounded-lg bg-teal-500 text-slate-950 font-semibold text-xs shadow-xl">
          {copiedToast}
        </div>
      )}

      {/* Hover Tooltip on Map Portal */}
      {mapHoverPortal && (
        <div
          className="pointer-events-none absolute z-30 px-2.5 py-2 rounded-xl bg-[#0c121b]/95 border border-slate-700/90 shadow-xl backdrop-blur-md text-xs whitespace-nowrap"
          style={{
            left: Math.min(
              (containerRef.current?.clientWidth ?? 800) - 220,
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
            {dimension === 'nether'
              ? `Nether (${mapHoverPortal.portal.nether_x}, ${mapHoverPortal.portal.nether_z}) → OW (${mapHoverPortal.portal.portal_x}, ${mapHoverPortal.portal.portal_z})`
              : `(${mapHoverPortal.portal.portal_x}, ${mapHoverPortal.portal.portal_y}, ${mapHoverPortal.portal.portal_z})`}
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

      {/* Hover Tooltip on Structure Pin */}
      {mapHoverStructure && !mapHoverPortal && (
        <div
          className="pointer-events-none absolute z-30 px-2.5 py-1.5 rounded-xl bg-[#0c121b]/95 border border-slate-700/90 shadow-xl backdrop-blur-md text-xs whitespace-nowrap"
          style={{
            left: Math.min(
              (containerRef.current?.clientWidth ?? 800) - 210,
              mapHoverStructure.screenX + 14
            ),
            top: Math.max(12, mapHoverStructure.screenY - 46),
          }}
        >
          <div className="font-semibold text-slate-100 flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: mapHoverStructure.item.has_ship
                  ? '#fbbf24'
                  : STRUCTURE_META_MAP[mapHoverStructure.item.kind]?.color,
              }}
            />
            <span>{mapHoverStructure.item.label}</span>
          </div>
          <div className="font-mono text-[11px] text-slate-300 mt-0.5">
            ({mapHoverStructure.item.x}, {mapHoverStructure.item.z})
            <span className="text-teal-400 font-sans text-[10px] ml-1.5">· Click to copy /tp</span>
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
            onClick={() => {
              if (dimension === 'end') {
                flyTo(0, 0, 6);
              } else if (analysis) {
                const div = dimension === 'nether' ? 8 : 1;
                flyTo(analysis.spawn_x / div, analysis.spawn_z / div, dimension === 'nether' ? 2 : 8);
              }
            }}
            title={dimension === 'end' ? 'Center on Main End Island' : 'Center on Spawn'}
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-emerald-300 flex items-center justify-center transition cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => flyTo(0, 0, dimension === 'nether' ? 2.5 : 12)}
            title="Fit Ring 1"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-teal-300 flex items-center justify-center transition cursor-pointer"
          >
            <CircleDot className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => flyTo(0, 0, dimension === 'nether' ? 10 : 72)}
            title="Fit All Rings"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-teal-300 flex items-center justify-center transition cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <div className="w-px h-5 bg-slate-800 mx-0.5" />
          <button
            type="button"
            onClick={onToggleTriangulator}
            title="Eye-of-Ender F3+C Triangulator"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              triangulatorOpen
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'hover:bg-slate-800 text-slate-300 hover:text-cyan-300'
            }`}
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setJumpOpen((v) => !v);
              setLayersMenuOpen(false);
            }}
            title="Jump to X, Z"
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
            title="Map Overlays & Structures"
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

        {/* Enhanced Layers & Structures Popover */}
        {layersMenuOpen && (
          <div className="w-64 max-h-[70vh] overflow-y-auto p-3 rounded-xl bg-[#0e141d]/95 backdrop-blur-md border border-slate-700/80 shadow-2xl space-y-3">
            <div className="space-y-1">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Map Layers
              </div>
              {(
                [
                  ['portals', 'End Portals (128)'],
                  ['netherLinkedPortals', 'Nether Linked Portals (÷8)'],
                  ['portalLabels', 'Eye Count Labels'],
                  ['rings', 'Stronghold Rings (1–8)'],
                  ['grid', 'Coordinate Grid'],
                  ['spawn', 'World Spawn'],
                  ['borders', 'Biome Contours'],
                  ['slimeChunks', 'Slime Chunks (Zoom In)'],
                ] as [keyof MapLayers, string][]
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-slate-800/70 text-xs text-slate-200 cursor-pointer"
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

            <div className="border-t border-slate-800 pt-2.5 space-y-1">
              <div className="px-1 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {dimension} Structures
                </span>
                <div className="flex gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => onSetDimensionStructures(dimension, true)}
                    className="text-teal-400 hover:underline cursor-pointer"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetDimensionStructures(dimension, false)}
                    className="text-slate-400 hover:underline cursor-pointer"
                  >
                    None
                  </button>
                </div>
              </div>
              {dimStructuresCatalog.map((s) => {
                const checked = enabledStructures.includes(s.kind);
                return (
                  <label
                    key={s.kind}
                    className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-slate-800/70 text-xs text-slate-200 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="w-4 h-3.5 rounded text-[8px] font-mono font-bold text-slate-950 flex items-center justify-center"
                        style={{ backgroundColor: s.color }}
                      >
                        {s.short}
                      </span>
                      <span>{s.label}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleStructure(s.kind)}
                      className="accent-teal-400 cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Top-Left Eye Tier Legend / Dimension Badge */}
      <div className="absolute top-3.5 left-3.5 z-20 hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#0d131d]/88 backdrop-blur-md border border-slate-800/90 text-[11px] text-slate-300 shadow-lg">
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
              <span className="text-slate-500 text-[10px]">
                {dimension === 'nether' ? 'NETHER' : dimension === 'end' ? 'END' : 'XZ'}
              </span>
              <span className="text-slate-100 font-semibold min-w-[100px]">
                {cursorCoords.x}, {cursorCoords.z}
              </span>
            </div>
            {dimension !== 'end' && (
              <>
                <div className="w-px h-4 bg-slate-800" />
                <div className="hidden sm:flex items-center gap-1.5">
                  <span
                    className={
                      dimension === 'nether'
                        ? 'text-emerald-400/80 text-[10px]'
                        : 'text-rose-400/80 text-[10px]'
                    }
                  >
                    {dimension === 'nether' ? 'OW' : 'NETHER'}
                  </span>
                  <span
                    className={
                      dimension === 'nether' ? 'text-emerald-200/90' : 'text-rose-200/90'
                    }
                  >
                    {dimension === 'nether'
                      ? `${cursorCoords.x * 8}, ${cursorCoords.z * 8}`
                      : `${Math.floor(cursorCoords.x / 8)}, ${Math.floor(cursorCoords.z / 8)}`}
                  </span>
                </div>
              </>
            )}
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
            Move cursor over {dimension} map to inspect coordinates &amp; biomes · Scroll to zoom · Drag to pan
          </span>
        )}
      </div>
    </div>
  );
};
