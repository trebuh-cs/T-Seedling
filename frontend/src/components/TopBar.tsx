import React, { useState, useRef, useEffect } from 'react';
import {
  Dices,
  Sparkles,
  Search,
  Zap,
  ChevronDown,
  Loader2,
  Compass,
} from 'lucide-react';
import { MC_VERSIONS, type McVersion, type PresetSeed, type SeedAnalysis } from '../types';

interface TopBarProps {
  seedInput: string;
  mcVersion: McVersion;
  analysis: SeedAnalysis | null;
  loading: boolean;
  presets: PresetSeed[];
  onSubmitSeed: (seed: string, mc?: McVersion) => void;
  onChangeVersion: (mc: McVersion) => void;
  onRandomSeed: () => void;
  onOpenScanner: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  seedInput,
  mcVersion,
  analysis,
  loading,
  presets,
  onSubmitSeed,
  onChangeVersion,
  onRandomSeed,
  onOpenScanner,
}) => {
  const [draft, setDraft] = useState(seedInput);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(seedInput);
  }, [seedInput]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setPresetsOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed.length > 0) {
      onSubmitSeed(trimmed);
    }
  };

  return (
    <header className="h-14 shrink-0 bg-[#0d121a] border-b border-slate-800/80 px-4 flex items-center justify-between gap-3 z-30 select-none">
      {/* Brand */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500/20 to-emerald-600/10 border border-teal-500/35 flex items-center justify-center shadow-[0_0_16px_rgba(20,184,166,0.18)]">
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
            <path
              d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5Z"
              stroke="#2dd4bf"
              strokeWidth="1.6"
              fill="rgba(20,184,166,0.12)"
            />
            <circle cx="12" cy="12" r="3.4" fill="#14b8a6" />
            <ellipse cx="12" cy="12" rx="1.15" ry="2.7" fill="#042f2e" />
            <circle cx="10.9" cy="10.8" r="0.7" fill="#99f6e4" />
          </svg>
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold tracking-tight text-slate-100 text-[15px]">
              T-Seedling
            </span>
            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-300 border border-teal-500/25">
              CUBIOMES
            </span>
          </div>
          <p className="text-[11px] text-slate-400 hidden sm:block">
            Biome Map &amp; 128 End Portal Eye Solver
          </p>
        </div>
      </div>

      {/* Center Seed Input + Version */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 flex-1 max-w-2xl">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Enter numeric or text Minecraft seed..."
            aria-label="Minecraft Seed"
            className="w-full h-9 pl-9 pr-24 rounded-lg bg-[#131b26] border border-slate-700/80 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400/70 focus:ring-2 focus:ring-teal-500/15 transition"
          />
          {analysis?.is_text_seed && draft.trim() === analysis.seed_input && (
            <span
              title={`Resolved Java hashCode: ${analysis.seed}`}
              className="absolute right-20 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 bg-slate-800/90 px-1.5 py-0.5 rounded border border-slate-700/60 hidden md:inline-block"
            >
              #{analysis.seed}
            </span>
          )}
          <button
            type="submit"
            disabled={loading}
            className="absolute right-1 top-1/2 -translate-y-1/2 h-7 px-3 rounded-md bg-teal-500 hover:bg-teal-400 active:bg-teal-600 text-slate-950 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
          </button>
        </div>

        {/* Random Seed */}
        <button
          type="button"
          onClick={onRandomSeed}
          disabled={loading}
          title="Generate Random Seed"
          className="h-9 px-2.5 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-slate-300 hover:text-teal-300 transition flex items-center gap-1.5 text-xs font-medium cursor-pointer shrink-0"
        >
          <Dices className="w-4 h-4" />
          <span className="hidden lg:inline">Random</span>
        </button>

        {/* Presets dropdown */}
        <div className="relative shrink-0" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setPresetsOpen((v) => !v)}
            className="h-9 px-2.5 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-slate-300 hover:text-amber-300 transition flex items-center gap-1.5 text-xs font-medium cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden xl:inline">Presets</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-70" />
          </button>

          {presetsOpen && (
            <div className="absolute right-0 mt-1.5 w-80 rounded-xl bg-[#111824] border border-slate-700/80 shadow-2xl p-1.5 z-50">
              <div className="px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Featured &amp; Verified Seeds
              </div>
              {presets.map((p) => (
                <button
                  key={p.seed}
                  type="button"
                  onClick={() => {
                    setPresetsOpen(false);
                    onSubmitSeed(p.seed, p.mc as McVersion);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-800/80 transition group cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100 group-hover:text-teal-300 transition">
                      {p.label}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                        p.badge.includes('12')
                          ? 'bg-amber-400/15 text-amber-300 border-amber-400/40'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      {p.badge}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-teal-400/90 mt-0.5">{p.seed}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    {p.description}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* MC Version Selector */}
        <select
          value={mcVersion}
          onChange={(e) => onChangeVersion(e.target.value as McVersion)}
          aria-label="Minecraft Version"
          className="h-9 px-2.5 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-xs font-mono text-slate-200 focus:outline-none focus:border-teal-400/70 cursor-pointer shrink-0"
        >
          {MC_VERSIONS.map((v) => (
            <option key={v} value={v} className="bg-[#111824]">
              Java {v}
            </option>
          ))}
        </select>
      </form>

      {/* Right Telemetry & Batch Scanner */}
      <div className="flex items-center gap-2.5 shrink-0">
        {analysis && (
          <div className="hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#131b26] border border-slate-800 text-[11px] font-mono">
            <Compass className="w-3.5 h-3.5 text-teal-400" />
            <span className="text-slate-400">Best</span>
            <span
              className={
                analysis.summary.max_eyes >= 12
                  ? 'text-amber-300 font-bold'
                  : analysis.summary.max_eyes >= 5
                  ? 'text-teal-300 font-bold'
                  : 'text-slate-200 font-semibold'
              }
            >
              {analysis.summary.max_eyes}/12
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">{analysis.elapsed_ms.toFixed(0)} ms</span>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenScanner}
          className="h-9 px-3 rounded-lg bg-gradient-to-r from-teal-500/15 to-emerald-500/10 hover:from-teal-500/25 hover:to-emerald-500/20 border border-teal-500/35 text-teal-200 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-[0_0_16px_rgba(20,184,166,0.1)]"
        >
          <Zap className="w-3.5 h-3.5 text-teal-300" />
          <span>Batch Scan</span>
        </button>
      </div>
    </header>
  );
};
