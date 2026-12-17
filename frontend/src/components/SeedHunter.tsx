import React, { useEffect, useState } from 'react';
import {
  X,
  Zap,
  Play,
  Pause,
  Square,
  ArrowUpRight,
  ShieldCheck,
  Flame,
  Cpu,
  Bookmark,
  Check,
  Download,
  SlidersHorizontal,
} from 'lucide-react';
import {
  downloadTextFile,
  fetchAnalysis,
  fetchGpuInfo,
  pauseHunt,
  resumeHunt,
  saveVaultEntry,
  startHunt,
  stopHunt,
} from '../api';
import {
  analysisToVaultEntry,
  eyeTierColor,
  STRUCTURE_CATALOG,
  type GpuInfo,
  type HuntHit,
  type HuntSnapshot,
  type McVersion,
  type ScanMode,
  type StructureKind,
} from '../types';

interface SeedHunterProps {
  mcVersion: McVersion;
  onClose: () => void;
  onOpenSeed: (seed: string, portalX?: number, portalZ?: number) => void;
  onVaultChanged: () => void;
}

const CAP_OPTIONS: { label: string; value: number | null }[] = [
  { label: '∞ Continuous', value: null },
  { label: '100k', value: 100_000 },
  { label: '1M', value: 1_000_000 },
  { label: '10M', value: 10_000_000 },
  { label: '100M', value: 100_000_000 },
  { label: '1B', value: 1_000_000_000 },
];

const BIOME_SUGGESTIONS = [
  '',
  'plains',
  'cherry_grove',
  'forest',
  'birch_forest',
  'savanna',
  'jungle',
  'badlands',
  'desert',
  'snowy_plains',
  'taiga',
  'mushroom_fields',
  'meadow',
  'stony_peaks',
];

function formatRate(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)} B/s`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} M/s`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} k/s`;
  return `${Math.round(n)} /s`;
}

function formatCount(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export const SeedHunter: React.FC<SeedHunterProps> = ({
  mcVersion,
  onClose,
  onOpenSeed,
  onVaultChanged,
}) => {
  const [gpu, setGpu] = useState<GpuInfo | null>(null);
  const [useGpu, setUseGpu] = useState<boolean>(true);
  const [minEyes, setMinEyes] = useState<number>(8);
  const [mode, setMode] = useState<ScanMode>('ring1');
  const [maxSeeds, setMaxSeeds] = useState<number | null>(100_000_000);
  const [startSeed, setStartSeed] = useState<string>('');
  const [onlyExact, setOnlyExact] = useState<boolean>(true);

  // Composable filters
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [maxDist, setMaxDist] = useState<string>('');
  const [spawnBiome, setSpawnBiome] = useState<string>('');
  const [owStruct, setOwStruct] = useState<string>('');
  const [owRadius, setOwRadius] = useState<number>(350);
  const [netherStruct, setNetherStruct] = useState<string>('');
  const [netherRadius, setNetherRadius] = useState<number>(250);

  const [snapshot, setSnapshot] = useState<HuntSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedSeeds, setSavedSeeds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Fetch GPU info & subscribe to live SSE stream
  useEffect(() => {
    fetchGpuInfo().then((info) => {
      setGpu(info);
      if (!info.available) {
        setUseGpu(false);
        setMinEyes(6);
        setMaxSeeds(100_000);
      }
    });

    const es = new EventSource('/api/hunt/stream');
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as HuntSnapshot;
        setSnapshot(data);
      } catch {
        // ignore parse errors
      }
    };
    return () => {
      es.close();
    };
  }, []);

  const isRunning = snapshot?.state === 'running';
  const isPaused = snapshot?.state === 'paused';

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const distNum = maxDist.trim() ? Number(maxDist) : null;
      const snap = await startHunt({
        start_seed: startSeed.trim() || undefined,
        min_eyes: minEyes,
        mode,
        mc_version: mcVersion,
        only_exact: onlyExact,
        max_portal_dist: distNum && !Number.isNaN(distNum) ? distNum : null,
        required_spawn_biome: spawnBiome.trim() || null,
        required_overworld_structure: owStruct
          ? { structure: owStruct as StructureKind, radius: owRadius }
          : null,
        required_nether_structure: netherStruct
          ? { structure: netherStruct as StructureKind, radius: netherRadius }
          : null,
        use_gpu: useGpu && Boolean(gpu?.available),
        max_seeds: maxSeeds,
        max_hits: 250,
      });
      setSnapshot(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start hunter');
    }
  };

  const handleSaveHit = async (hit: HuntHit, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const full = await fetchAnalysis(hit.seed, mcVersion);
      const entry = analysisToVaultEntry(
        full,
        `${hit.max_eyes}-Eye R${hit.ring} (${hit.seed})`
      );
      if (hit.matched_notes.length > 0) {
        entry.notes = hit.matched_notes.join(' · ');
      }
      await saveVaultEntry(entry);
      setSavedSeeds((prev) => new Set(prev).add(hit.seed));
      onVaultChanged();
    } catch {
      // ignore
    }
  };

  const exportHits = (fmt: 'csv' | 'jsonl') => {
    if (!snapshot || snapshot.hits.length === 0) return;
    if (fmt === 'jsonl') {
      const body = snapshot.hits.map((h) => JSON.stringify(h)).join('\n') + '\n';
      downloadTextFile('t-seedling-hunt-hits.jsonl', body, 'application/x-ndjson');
    } else {
      const header = 'seed,max_eyes,pre_lit,exact,ring,portal_x,portal_y,portal_z,dist_origin,via_gpu,notes\n';
      const rows = snapshot.hits
        .map(
          (h) =>
            `${h.seed},${h.max_eyes},${h.pre_lit},${h.exact_guaranteed},${h.ring},${h.portal_x},${h.portal_y},${h.portal_z},${h.dist_origin},${h.via_gpu},"${h.matched_notes.join('; ')}"`
        )
        .join('\n');
      downloadTextFile('t-seedling-hunt-hits.csv', header + rows + '\n', 'text/csv');
    }
  };

  const owStructures = STRUCTURE_CATALOG.filter((s) => s.dim === 'overworld');
  const netherStructures = STRUCTURE_CATALOG.filter((s) => s.dim === 'nether');

  const progressPct =
    snapshot && maxSeeds && maxSeeds > 0
      ? Math.min(100, (snapshot.seeds_scanned / maxSeeds) * 100)
      : null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl max-h-[90vh] rounded-2xl bg-[#0e141d] border border-slate-700/80 shadow-[0_24px_80px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-[#121c29] to-[#0e141d]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-500/15 border border-teal-500/35 flex items-center justify-center">
              <Zap className="w-4 h-4 text-teal-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  Streaming Multi-Million Seed Hunter
                </h2>
                {gpu?.available && (
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                    GPU: {gpu.name} ({gpu.backend})
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Real-time SSE stream · Composable structure &amp; biome filters · Java {mcVersion}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Seed Hunter"
            title="Close (Esc)"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Config Form */}
        <form onSubmit={handleStart} className="p-4 border-b border-slate-800/80 space-y-3.5 bg-[#0b1017]">
          {/* Engine Mode Row */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {/* Compute Engine */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Compute Engine
              </label>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#131b26] border border-slate-700/80">
                <button
                  type="button"
                  disabled={!gpu?.available || isRunning}
                  onClick={() => {
                    setUseGpu(true);
                    if (minEyes < 8) setMinEyes(8);
                    setMaxSeeds(100_000_000);
                  }}
                  className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-40 ${
                    useGpu && gpu?.available
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/45'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  GPU
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setUseGpu(false);
                    if (minEyes > 7) setMinEyes(6);
                    setMaxSeeds(100_000);
                  }}
                  className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-40 ${
                    !useGpu || !gpu?.available
                      ? 'bg-teal-500/20 text-teal-300 border border-teal-500/45'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  CPU
                </button>
              </div>
            </div>

            {/* Min Eyes */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Minimum Eyes:{' '}
                <span className="font-mono text-teal-300 font-bold text-xs">{minEyes}/12</span>
              </label>
              <input
                type="range"
                min={useGpu ? 7 : 4}
                max={12}
                value={minEyes}
                disabled={isRunning}
                onChange={(e) => setMinEyes(Number(e.target.value))}
                className="w-full accent-teal-400 mt-2 cursor-pointer"
              />
            </div>

            {/* Ring Scope */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Stronghold Scope
              </label>
              <select
                value={useGpu ? 'ring1' : mode}
                disabled={useGpu || isRunning}
                onChange={(e) => setMode(e.target.value as ScanMode)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#131b26] border border-slate-700/80 text-xs text-slate-100 focus:outline-none focus:border-teal-400 cursor-pointer disabled:opacity-60"
              >
                <option value="ring1" className="bg-[#111824]">
                  {useGpu ? 'Ring 1 (65,536× GPU)' : 'Ring 1 Turbo (3/seed)'}
                </option>
                <option value="rings1_to2" className="bg-[#111824]">
                  Rings 1–2 (9/seed)
                </option>
                <option value="all128" className="bg-[#111824]">
                  All 128 Strongholds
                </option>
              </select>
            </div>

            {/* Start Seed */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Start Seed (Optional)
              </label>
              <input
                type="text"
                value={startSeed}
                disabled={isRunning}
                onChange={(e) => setStartSeed(e.target.value)}
                placeholder="Random 64-bit"
                className="w-full h-9 px-2.5 rounded-lg bg-[#131b26] border border-slate-700/80 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
              />
            </div>
          </div>

          {/* Target Seed Cap + Composable Filter Toggle + Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[11px] text-slate-400 mr-1">Limit:</span>
              {CAP_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setMaxSeeds(opt.value)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono border transition cursor-pointer disabled:opacity-50 ${
                    maxSeeds === opt.value
                      ? 'bg-teal-500/20 text-teal-200 border-teal-400/60 font-semibold'
                      : 'bg-[#131b26] text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`ml-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition flex items-center gap-1 cursor-pointer ${
                  showFilters || maxDist || spawnBiome || owStruct || netherStruct
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    : 'bg-[#131b26] text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Filters</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {!isRunning && !isPaused && (
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-teal-500 hover:bg-teal-400 active:bg-teal-600 text-slate-950 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{useGpu && gpu?.available ? 'Launch GPU Hunt' : 'Start Stream Hunt'}</span>
                </button>
              )}

              {isRunning && (
                <button
                  type="button"
                  onClick={() => pauseHunt().then(setSnapshot)}
                  className="h-9 px-3.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/45 text-amber-200 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </button>
              )}

              {isPaused && (
                <button
                  type="button"
                  onClick={() => resumeHunt().then(setSnapshot)}
                  className="h-9 px-3.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Resume</span>
                </button>
              )}

              {(isRunning || isPaused) && (
                <button
                  type="button"
                  onClick={() => stopHunt().then(setSnapshot)}
                  className="h-9 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              )}
            </div>
          </div>

          {/* Composable Filter Builder Panel */}
          {showFilters && (
            <div className="p-3 rounded-xl bg-[#111824] border border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[10px] uppercase text-slate-400 mb-1">
                  Max Portal Distance (m)
                </label>
                <input
                  type="number"
                  value={maxDist}
                  disabled={isRunning}
                  onChange={(e) => setMaxDist(e.target.value)}
                  placeholder="e.g. 1650"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0d121a] border border-slate-700 font-mono text-slate-100 placeholder:text-slate-600"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase text-slate-400 mb-1">
                  Spawn Biome Contains
                </label>
                <select
                  value={spawnBiome}
                  disabled={isRunning}
                  onChange={(e) => setSpawnBiome(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg bg-[#0d121a] border border-slate-700 text-slate-100"
                >
                  <option value="">Any Spawn Biome</option>
                  {BIOME_SUGGESTIONS.filter(Boolean).map((b) => (
                    <option key={b} value={b}>
                      {b.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] uppercase text-slate-400 mb-1">
                  Overworld Structure (≤ {owRadius}m)
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={owStruct}
                    disabled={isRunning}
                    onChange={(e) => setOwStruct(e.target.value)}
                    className="flex-1 min-w-0 h-8 px-1.5 rounded-lg bg-[#0d121a] border border-slate-700 text-slate-100"
                  >
                    <option value="">None</option>
                    {owStructures.map((s) => (
                      <option key={s.kind} value={s.kind}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={owRadius}
                    disabled={isRunning}
                    onChange={(e) => setOwRadius(Number(e.target.value) || 350)}
                    className="w-16 h-8 px-1.5 rounded-lg bg-[#0d121a] border border-slate-700 font-mono text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] uppercase text-slate-400 mb-1">
                  Nether Structure (≤ {netherRadius}m)
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={netherStruct}
                    disabled={isRunning}
                    onChange={(e) => setNetherStruct(e.target.value)}
                    className="flex-1 min-w-0 h-8 px-1.5 rounded-lg bg-[#0d121a] border border-slate-700 text-slate-100"
                  >
                    <option value="">None</option>
                    {netherStructures.map((s) => (
                      <option key={s.kind} value={s.kind}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={netherRadius}
                    disabled={isRunning}
                    onChange={(e) => setNetherRadius(Number(e.target.value) || 250)}
                    className="w-16 h-8 px-1.5 rounded-lg bg-[#0d121a] border border-slate-700 font-mono text-slate-100"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-slate-300 cursor-pointer sm:col-span-2">
                <input
                  type="checkbox"
                  checked={onlyExact}
                  disabled={useGpu || isRunning}
                  onChange={(e) => setOnlyExact(e.target.checked)}
                  className="accent-teal-400 cursor-pointer"
                />
                <span>100% Exact clean portal chunks only (cave-independent)</span>
              </label>
            </div>
          )}

          {error && (
            <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {error}
            </div>
          )}
        </form>

        {/* Live Telemetry + Results */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {snapshot && snapshot.job_id > 0 && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Status</div>
                  <div className="text-xs font-mono font-bold mt-0.5 flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isRunning
                          ? 'bg-emerald-400 animate-pulse'
                          : isPaused
                          ? 'bg-amber-400'
                          : 'bg-slate-500'
                      }`}
                    />
                    <span className="uppercase text-slate-100">{snapshot.state}</span>
                    {snapshot.using_gpu && (
                      <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-300">
                        GPU
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Seeds Scanned</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-0.5">
                    {formatCount(snapshot.seeds_scanned)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Speed</div>
                  <div className="text-sm font-mono font-bold text-teal-300 mt-0.5">
                    {formatRate(snapshot.seeds_per_sec)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Elapsed</div>
                  <div className="text-sm font-mono font-bold text-slate-200 mt-0.5">
                    {(snapshot.elapsed_ms / 1000).toFixed(2)}s
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Verified Hits</div>
                  <div className="text-sm font-mono font-bold text-amber-300 mt-0.5">
                    {snapshot.total_hits.toLocaleString()}
                  </div>
                </div>
              </div>

              {progressPct !== null && (
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}

              {snapshot.hits.length > 0 && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-400">
                    Top {snapshot.hits.length} Cubiomes-verified hits (click to open on map)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => exportHits('csv')}
                      className="px-2 py-1 rounded-md bg-[#131b26] hover:bg-slate-800 border border-slate-700/80 text-[11px] text-slate-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => exportHits('jsonl')}
                      className="px-2 py-1 rounded-md bg-[#131b26] hover:bg-slate-800 border border-slate-700/80 text-[11px] text-slate-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      JSONL
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {(!snapshot || snapshot.hits.length === 0) && !isRunning && (
            <div className="text-center py-10 text-xs text-slate-400 space-y-1.5">
              <Zap className="w-8 h-8 text-teal-500/40 mx-auto mb-2" />
              <p className="text-slate-200 font-medium">
                {gpu?.available
                  ? `GPU Turbo Ready on ${gpu.name} — hundreds of millions of seeds/sec`
                  : 'Multi-threaded Rayon CPU Hunter ready'}
              </p>
              <p className="text-slate-500 max-w-lg mx-auto">
                Click Launch GPU Hunt to search 100M+ world seeds for rare 8–12 eye portals in
                under a second, or switch to CPU mode to scan all 128 strongholds with custom
                biome &amp; structure filters.
              </p>
            </div>
          )}

          {snapshot && snapshot.hits.length > 0 && (
            <div className="space-y-1.5">
              {snapshot.hits.map((hit, idx) => {
                const tier = eyeTierColor(hit.max_eyes, hit.pre_lit);
                const isSaved = savedSeeds.has(hit.seed);
                return (
                  <div
                    key={`${hit.seed}-${idx}`}
                    onClick={() => {
                      onOpenSeed(hit.seed, hit.portal_x, hit.portal_z);
                      onClose();
                    }}
                    className="px-3 py-2.5 rounded-xl bg-[#121925] hover:bg-[#182233] border border-slate-800 hover:border-teal-500/45 transition flex items-center justify-between gap-3 cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[11px] font-mono text-slate-500 w-6">#{idx + 1}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold inline-flex items-center gap-1 ${tier.badgeClass}`}
                      >
                        {hit.pre_lit && <Flame className="w-3 h-3 text-amber-300" />}
                        {hit.max_eyes}/12
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-slate-100 group-hover:text-teal-300 truncate">
                            {hit.seed}
                          </span>
                          {hit.exact_guaranteed && (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          )}
                          {hit.via_gpu && (
                            <span className="text-[9px] font-mono px-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              GPU
                            </span>
                          )}
                        </div>
                        {hit.matched_notes.length > 0 && (
                          <div className="text-[10px] text-amber-300/90 mt-0.5 truncate">
                            {hit.matched_notes.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-mono text-slate-400">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        R{hit.ring}
                      </span>
                      <span className="hidden sm:inline">
                        ({hit.portal_x}, {hit.portal_y}, {hit.portal_z})
                      </span>
                      <span>{Math.round(hit.dist_origin).toLocaleString()}m</span>
                      <button
                        type="button"
                        onClick={(e) => handleSaveHit(hit, e)}
                        title="Save seed to Vault"
                        className={`p-1.5 rounded-lg border transition cursor-pointer ${
                          isSaved
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#0e141d] border-slate-700 text-slate-400 hover:text-amber-300 hover:border-amber-400/50'
                        }`}
                      >
                        {isSaved ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                      </button>
                      <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-teal-300" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
