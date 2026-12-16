import React, { useState } from 'react';
import {
  X,
  Zap,
  Loader2,
  Play,
  ArrowUpRight,
  ShieldCheck,
  Flame,
  Gauge,
} from 'lucide-react';
import { runBatchScan } from '../api';
import {
  eyeTierColor,
  type BatchScanResult,
  type McVersion,
  type ScanMode,
} from '../types';

interface BatchScannerProps {
  mcVersion: McVersion;
  onClose: () => void;
  onOpenSeed: (seed: string, portalX?: number, portalZ?: number) => void;
}

const COUNT_PRESETS = [1000, 5000, 10000, 25000, 50000, 100000];

export const BatchScanner: React.FC<BatchScannerProps> = ({
  mcVersion,
  onClose,
  onOpenSeed,
}) => {
  const [count, setCount] = useState<number>(10000);
  const [minEyes, setMinEyes] = useState<number>(6);
  const [mode, setMode] = useState<ScanMode>('ring1');
  const [startSeed, setStartSeed] = useState<string>('');
  const [onlyExact, setOnlyExact] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchScanResult | null>(null);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      const res = await runBatchScan({
        start_seed: startSeed.trim() || undefined,
        count,
        min_eyes: minEyes,
        mode,
        mc_version: mcVersion,
        max_results: 100,
        only_exact: onlyExact,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] rounded-2xl bg-[#0e141d] border border-slate-700/80 shadow-[0_24px_80px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-[#121c29] to-[#0e141d]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-500/15 border border-teal-500/35 flex items-center justify-center">
              <Zap className="w-4 h-4 text-teal-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                High-Speed Multi-Seed Batch Scanner
              </h2>
              <p className="text-xs text-slate-400">
                Parallel Rayon + Cubiomes-verified engine · Java {mcVersion}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleScan} className="p-5 border-b border-slate-800/80 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Scope / Mode */}
            <div>
              <label className="block text-[11px] font-medium text-slate-400 uppercase tracking-wider mb-1.5">
                Scan Scope
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as ScanMode)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#131b26] border border-slate-700/80 text-xs text-slate-100 focus:outline-none focus:border-teal-400/70 cursor-pointer"
              >
                <option value="ring1" className="bg-[#111824]">
                  Ring 1 Turbo (3 portals/seed)
                </option>
                <option value="rings1_to2" className="bg-[#111824]">
                  Rings 1–2 (9 portals/seed)
                </option>
                <option value="all128" className="bg-[#111824]">
                  All 128 Strongholds (128/seed)
                </option>
              </select>
            </div>

            {/* Min Eyes */}
            <div>
              <label className="block text-[11px] font-medium text-slate-400 uppercase tracking-wider mb-1.5">
                Minimum Eyes:{' '}
                <span className="font-mono text-teal-300 font-bold">{minEyes}/12</span>
              </label>
              <input
                type="range"
                min={4}
                max={12}
                value={minEyes}
                onChange={(e) => setMinEyes(Number(e.target.value))}
                className="w-full accent-teal-400 mt-1.5 cursor-pointer"
              />
            </div>

            {/* Start Seed */}
            <div>
              <label className="block text-[11px] font-medium text-slate-400 uppercase tracking-wider mb-1.5">
                Start Seed (optional)
              </label>
              <input
                type="text"
                value={startSeed}
                onChange={(e) => setStartSeed(e.target.value)}
                placeholder="Random 64-bit seed"
                className="w-full h-9 px-3 rounded-lg bg-[#131b26] border border-slate-700/80 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400/70"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-slate-400 mr-1">Seeds:</span>
              {COUNT_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono border transition cursor-pointer ${
                    count === n
                      ? 'bg-teal-500/20 text-teal-200 border-teal-400/60 font-semibold'
                      : 'bg-[#131b26] text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {n >= 1000 ? `${n / 1000}k` : n}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyExact}
                  onChange={(e) => setOnlyExact(e.target.checked)}
                  className="rounded accent-teal-400 cursor-pointer"
                />
                <span>100% Exact chunks only</span>
              </label>

              <button
                type="submit"
                disabled={running}
                className="h-9 px-4 rounded-lg bg-teal-500 hover:bg-teal-400 active:bg-teal-600 text-slate-950 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {running ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Scanning...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Run Scan</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {error}
            </div>
          )}
        </form>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {!result && !running && (
            <div className="text-center py-10 text-slate-400 text-xs space-y-1.5">
              <Gauge className="w-8 h-8 text-teal-500/50 mx-auto mb-2" />
              <p className="text-slate-300 font-medium">
                Ready to scan thousands of seeds in milliseconds
              </p>
              <p className="text-slate-500 max-w-md mx-auto">
                Uses an all-valid-biomes pre-filter with O(1) 760-step Xoroshiro jumps, then
                verifies every hit with full Cubiomes biome snapping. Click any hit to jump
                straight into its Biome Map.
              </p>
            </div>
          )}

          {result && (
            <>
              {/* Telemetry Banner */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Throughput</div>
                  <div className="text-sm font-mono font-bold text-teal-300 mt-0.5">
                    {Math.round(result.seeds_per_sec).toLocaleString()} seeds/s
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Portal Rate</div>
                  <div className="text-sm font-mono font-bold text-emerald-300 mt-0.5">
                    {Math.round(result.portals_per_sec).toLocaleString()} /s
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Elapsed</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-0.5">
                    {result.elapsed_ms.toFixed(1)} ms
                  </div>
                </div>
                <div className="rounded-xl bg-[#131b26] border border-slate-800 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">Verified Hits</div>
                  <div className="text-sm font-mono font-bold text-amber-300 mt-0.5">
                    {result.total_matches.toLocaleString()}
                  </div>
                </div>
              </div>

              {result.hits.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No seeds reached {minEyes}+ eyes in this batch of{' '}
                  {result.seeds_scanned.toLocaleString()} seeds. Try lowering min eyes or
                  increasing seed count!
                </div>
              ) : (
                <div className="space-y-1.5">
                  {result.hits.map((hit, idx) => {
                    const tier = eyeTierColor(hit.max_eyes, hit.pre_lit);
                    return (
                      <button
                        key={`${hit.seed}-${idx}`}
                        type="button"
                        onClick={() => {
                          onOpenSeed(hit.seed, hit.portal_x, hit.portal_z);
                          onClose();
                        }}
                        className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#121925] hover:bg-[#182233] border border-slate-800 hover:border-teal-500/45 transition flex items-center justify-between gap-3 cursor-pointer group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-[11px] font-mono text-slate-500 w-6">
                            #{idx + 1}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold inline-flex items-center gap-1 ${tier.badgeClass}`}
                          >
                            {hit.pre_lit && <Flame className="w-3 h-3 text-amber-300" />}
                            {hit.max_eyes}/12
                          </span>
                          <span className="font-mono text-xs font-semibold text-slate-100 group-hover:text-teal-300 truncate">
                            {hit.seed}
                          </span>
                          {hit.exact_guaranteed && (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0 text-[11px] font-mono text-slate-400">
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                            R{hit.ring}
                          </span>
                          <span>
                            ({hit.portal_x}, {hit.portal_z})
                          </span>
                          <span className="hidden sm:inline">
                            {Math.round(hit.dist_origin).toLocaleString()}m
                          </span>
                          <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-teal-300 transition" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
