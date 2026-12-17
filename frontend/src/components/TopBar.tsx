import React, { useState, useRef, useEffect } from 'react';
import {
  Dices,
  Sparkles,
  Search,
  Zap,
  ChevronDown,
  Loader2,
  Bookmark,
  Check,
  Globe,
  Flame,
  Orbit,
} from 'lucide-react';
import {
  MC_VERSIONS,
  type Dimension,
  type GpuInfo,
  type McVersion,
  type PresetSeed,
  type SeedAnalysis,
} from '../types';

interface TopBarProps {
  seedInput: string;
  mcVersion: McVersion;
  dimension: Dimension;
  analysis: SeedAnalysis | null;
  loading: boolean;
  presets: PresetSeed[];
  gpuInfo: GpuInfo | null;
  vaultCount: number;
  isCurrentSaved: boolean;
  onSubmitSeed: (seed: string, mc?: McVersion) => void;
  onChangeVersion: (mc: McVersion) => void;
  onChangeDimension: (dim: Dimension) => void;
  onRandomSeed: () => void;
  onSaveCurrentSeed: () => void;
  onOpenVault: () => void;
  onOpenHunter: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  seedInput,
  mcVersion,
  dimension,
  analysis,
  loading,
  presets,
  gpuInfo,
  vaultCount,
  isCurrentSaved,
  onSubmitSeed,
  onChangeVersion,
  onChangeDimension,
  onRandomSeed,
  onSaveCurrentSeed,
  onOpenVault,
  onOpenHunter,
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
    <header className="h-14 shrink-0 bg-[#0d121a] border-b border-slate-800/80 px-3.5 flex items-center justify-between gap-2.5 z-30 select-none">
      {/* Brand */}
      <div className="flex items-center gap-2 shrink-0">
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
        <div className="leading-tight hidden md:block">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold tracking-tight text-slate-100 text-[15px]">
              T-Seedling
            </span>
            <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-300 border border-teal-500/25">
              v0.2
            </span>
          </div>
        </div>
      </div>

      {/* Dimension Tabs */}
      <div className="flex items-center p-0.5 rounded-lg bg-[#090d13] border border-slate-800 shrink-0">
        {(
          [
            { id: 'overworld', label: 'Overworld', icon: Globe, activeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
            { id: 'nether', label: 'Nether', icon: Flame, activeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
            { id: 'end', label: 'End', icon: Orbit, activeClass: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40' },
          ] as const
        ).map((d) => {
          const Icon = d.icon;
          const active = dimension === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => onChangeDimension(d.id)}
              title={`Switch to ${d.label} map (Overworld ↔ Nether auto-syncs 8:1 coordinates)`}
              className={`h-8 px-2.5 rounded-md text-xs font-medium border transition flex items-center gap-1.5 cursor-pointer ${
                active
                  ? d.activeClass
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{d.label}</span>
            </button>
          );
        })}
      </div>

      {/* Seed Input + Controls */}
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5 flex-1 max-w-xl min-w-0">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Numeric or text seed..."
            aria-label="Minecraft Seed"
            className="w-full h-9 pl-8 pr-16 rounded-lg bg-[#131b26] border border-slate-700/80 text-xs sm:text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400/70 focus:ring-2 focus:ring-teal-500/15 transition"
          />
          {analysis?.is_text_seed && draft.trim() === analysis.seed_input && (
            <span
              title={`Resolved Java hashCode: ${analysis.seed}`}
              className="absolute right-14 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 bg-slate-800/90 px-1.5 py-0.5 rounded border border-slate-700/60 hidden 2xl:inline-block"
            >
              #{analysis.seed}
            </span>
          )}
          <button
            type="submit"
            disabled={loading}
            className="absolute right-1 top-1/2 -translate-y-1/2 h-7 px-2.5 rounded-md bg-teal-500 hover:bg-teal-400 active:bg-teal-600 text-slate-950 font-semibold text-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
          </button>
        </div>

        <button
          type="button"
          onClick={onRandomSeed}
          disabled={loading}
          title="Random Seed"
          className="h-9 w-9 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-slate-300 hover:text-teal-300 transition flex items-center justify-center cursor-pointer shrink-0"
        >
          <Dices className="w-4 h-4" />
        </button>

        {/* Presets */}
        <div className="relative shrink-0" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setPresetsOpen((v) => !v)}
            title="Featured & Verified Seeds"
            className="h-9 px-2 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-slate-300 hover:text-amber-300 transition flex items-center gap-1 text-xs font-medium cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <ChevronDown className="w-3 h-3 opacity-70" />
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
                        p.badge.includes('12') || p.badge.includes('7')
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

        {/* MC Version */}
        <select
          value={mcVersion}
          onChange={(e) => onChangeVersion(e.target.value as McVersion)}
          aria-label="Minecraft Version"
          className="h-9 px-2 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-xs font-mono text-slate-200 focus:outline-none focus:border-teal-400/70 cursor-pointer shrink-0"
        >
          {MC_VERSIONS.map((v) => (
            <option key={v} value={v} className="bg-[#111824]">
              {v}
            </option>
          ))}
        </select>
      </form>

      {/* Right Vault + Seed Hunter Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onSaveCurrentSeed}
          disabled={!analysis}
          title={isCurrentSaved ? 'Saved in Seed Vault (click to update)' : 'Save current seed to Vault'}
          className={`h-9 w-9 rounded-lg border transition flex items-center justify-center cursor-pointer disabled:opacity-50 ${
            isCurrentSaved
              ? 'bg-amber-400/15 border-amber-400/45 text-amber-300'
              : 'bg-[#131b26] hover:bg-[#1a2535] border-slate-700/80 text-slate-300 hover:text-amber-300'
          }`}
        >
          {isCurrentSaved ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenVault}
          className="h-9 px-2.5 rounded-lg bg-[#131b26] hover:bg-[#1a2535] border border-slate-700/80 text-slate-200 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
        >
          <Bookmark className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden lg:inline">Vault</span>
          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-300">
            {vaultCount}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenHunter}
          className="h-9 px-3 rounded-lg bg-gradient-to-r from-teal-500/15 to-emerald-500/10 hover:from-teal-500/25 hover:to-emerald-500/20 border border-teal-500/35 text-teal-200 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-[0_0_16px_rgba(20,184,166,0.1)]"
        >
          <Zap className="w-3.5 h-3.5 text-teal-300" />
          <span>Seed Hunter</span>
          {gpuInfo?.available && (
            <span className="text-[9px] font-mono px-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hidden sm:inline">
              GPU
            </span>
          )}
        </button>
      </div>
    </header>
  );
};
