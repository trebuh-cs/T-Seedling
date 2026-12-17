import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  Filter,
  Flame,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { downloadTextFile } from '../api';
import {
  eyeTierColor,
  type PortalInfo,
  type PortalSortKey,
  type SeedAnalysis,
} from '../types';

interface PortalListProps {
  analysis: SeedAnalysis | null;
  loading: boolean;
  selectedPortalId: number | null;
  hoveredPortalId: number | null;
  onSelectPortal: (portal: PortalInfo) => void;
  onHoverPortal: (id: number | null) => void;
}

export const PortalList: React.FC<PortalListProps> = ({
  analysis,
  loading,
  selectedPortalId,
  hoveredPortalId,
  onSelectPortal,
  onHoverPortal,
}) => {
  const [sortBy, setSortBy] = useState<PortalSortKey>('eyes');
  const [minEyes, setMinEyes] = useState<number>(0);
  const [ringFilter, setRingFilter] = useState<number | null>(null);
  const [exactOnly, setExactOnly] = useState<boolean>(false);
  const [query, setQuery] = useState<string>('');

  const filteredPortals = useMemo(() => {
    if (!analysis) return [];
    const q = query.trim().toLowerCase();

    const list = analysis.portals.filter((p) => {
      if (p.eye_count < minEyes) return false;
      if (ringFilter !== null && p.ring !== ringFilter) return false;
      if (exactOnly && !p.exact_guaranteed) return false;
      if (q) {
        const hay = `#${p.stronghold_index} r${p.ring} ring ${p.ring} ${p.biome_name.toLowerCase()} ${p.portal_x} ${p.portal_z}`;
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'eyes':
          return (
            b.eye_count - a.eye_count ||
            Number(b.pre_lit) - Number(a.pre_lit) ||
            Number(b.exact_guaranteed) - Number(a.exact_guaranteed) ||
            a.dist_origin - b.dist_origin
          );
        case 'dist_spawn':
          return a.dist_spawn - b.dist_spawn;
        case 'dist_origin':
          return a.dist_origin - b.dist_origin;
        case 'ring':
          return a.ring - b.ring || b.eye_count - a.eye_count || a.dist_origin - b.dist_origin;
      }
    });

    return list;
  }, [analysis, sortBy, minEyes, ringFilter, exactOnly, query]);

  const maxHistCount = useMemo(() => {
    if (!analysis) return 1;
    return Math.max(1, ...analysis.summary.eye_distribution);
  }, [analysis]);

  return (
    <aside className="w-[368px] shrink-0 bg-[#0d121a] border-l border-slate-800/90 flex flex-col h-full select-none z-20">
      {/* Header & Summary */}
      <div className="p-3.5 border-b border-slate-800/80 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
              <span>End Portals</span>
              <span className="text-[11px] font-mono font-medium px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/70">
                {filteredPortals.length}/{analysis?.summary.total_portals ?? 128}
              </span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Click any portal to fly to it &amp; inspect eyes
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {analysis && analysis.summary.pre_lit_count > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/40 shadow-[0_0_12px_rgba(251,191,36,0.25)]">
                <Sparkles className="w-3 h-3" />
                PRE-LIT!
              </span>
            )}
            {analysis && (
              <button
                type="button"
                onClick={() => {
                  const header =
                    'rank,stronghold_id,ring,eyes,pre_lit,exact,portal_x,portal_y,portal_z,nether_x,nether_z,dist_origin,dist_spawn,biome\n';
                  const rows = filteredPortals
                    .map(
                      (p, i) =>
                        `${i + 1},${p.stronghold_index},${p.ring},${p.eye_count},${p.pre_lit},${p.exact_guaranteed},${p.portal_x},${p.portal_y},${p.portal_z},${p.nether_x},${p.nether_z},${p.dist_origin},${p.dist_spawn},"${p.biome_name}"`
                    )
                    .join('\n');
                  downloadTextFile(
                    `t-seedling-${analysis.seed}-portals.csv`,
                    header + rows + '\n',
                    'text/csv'
                  );
                }}
                title="Export End Portals list as CSV"
                className="p-1.5 rounded-lg bg-[#131b26] hover:bg-slate-800 border border-slate-700/70 text-slate-400 hover:text-teal-300 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Interactive Eye Distribution Histogram (0..12) */}
        {analysis && (
          <div className="rounded-xl bg-[#111824] border border-slate-800/90 p-2.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400 mb-2">
              <span className="uppercase tracking-wider font-medium">Eye Distribution</span>
              <span className="font-mono">
                Avg <strong className="text-slate-200">{analysis.summary.avg_eyes.toFixed(2)}</strong> · Max{' '}
                <strong className="text-teal-300">{analysis.summary.max_eyes}</strong>
              </span>
            </div>
            <div className="grid grid-cols-13 gap-1 items-end h-11">
              {analysis.summary.eye_distribution.map((cnt, eyes) => {
                const active = eyes >= minEyes;
                const pct = cnt > 0 ? Math.max(14, Math.round((cnt / maxHistCount) * 100)) : 5;
                const barColor =
                  eyes >= 12
                    ? 'bg-amber-400'
                    : eyes >= 6
                    ? 'bg-amber-500/90'
                    : eyes >= 4
                    ? 'bg-teal-400'
                    : eyes >= 2
                    ? 'bg-sky-400/80'
                    : 'bg-slate-600/80';
                return (
                  <button
                    key={eyes}
                    type="button"
                    onClick={() => setMinEyes(minEyes === eyes ? 0 : eyes)}
                    title={`${eyes} eyes: ${cnt} portal${cnt === 1 ? '' : 's'} (click to filter ≥ ${eyes})`}
                    className="flex flex-col items-center gap-1 group cursor-pointer h-full justify-end"
                  >
                    <div
                      className={`w-full rounded-t-[3px] transition-all ${barColor} ${
                        cnt === 0
                          ? 'opacity-15'
                          : active
                          ? 'opacity-95 group-hover:brightness-125'
                          : 'opacity-25'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                    <span
                      className={`text-[9px] font-mono leading-none ${
                        minEyes === eyes && eyes > 0
                          ? 'text-teal-300 font-bold'
                          : 'text-slate-500 group-hover:text-slate-300'
                      }`}
                    >
                      {eyes}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Search & Sort Controls */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter biome, ring, coords..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#131b26] border border-slate-700/70 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-teal-400/60"
            />
          </div>

          <div className="relative shrink-0">
            <ArrowUpDown className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as PortalSortKey)}
              aria-label="Sort Portals"
              className="h-8 pl-6 pr-2 rounded-lg bg-[#131b26] border border-slate-700/70 text-[11px] font-medium text-slate-200 focus:outline-none focus:border-teal-400/60 cursor-pointer"
            >
              <option value="eyes" className="bg-[#111824]">Most Eyes</option>
              <option value="dist_spawn" className="bg-[#111824]">Near Spawn</option>
              <option value="dist_origin" className="bg-[#111824]">Near (0,0)</option>
              <option value="ring" className="bg-[#111824]">Ring Order</option>
            </select>
          </div>
        </div>

        {/* Quick Filter Chips */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <Filter className="w-3 h-3 text-slate-500 mr-0.5" />
          {[
            { label: 'All', active: minEyes === 0 && ringFilter === null && !exactOnly, onClick: () => { setMinEyes(0); setRingFilter(null); setExactOnly(false); } },
            { label: '≥ 3 Eyes', active: minEyes === 3, onClick: () => setMinEyes(minEyes === 3 ? 0 : 3) },
            { label: '≥ 4 Eyes', active: minEyes === 4, onClick: () => setMinEyes(minEyes === 4 ? 0 : 4) },
            { label: 'Ring 1', active: ringFilter === 1, onClick: () => setRingFilter(ringFilter === 1 ? null : 1) },
            { label: 'Exact', active: exactOnly, onClick: () => setExactOnly(!exactOnly) },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.onClick}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                chip.active
                  ? 'bg-teal-500/15 text-teal-300 border-teal-500/45'
                  : 'bg-[#131b26] text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Portal Rows */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {loading && !analysis && (
          <div className="space-y-2 p-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-16 rounded-xl bg-slate-800/40 animate-pulse border border-slate-800/60"
              />
            ))}
          </div>
        )}

        {!loading && filteredPortals.length === 0 && (
          <div className="text-center py-12 px-4 text-slate-500 text-xs">
            No End Portals match the current filters.
          </div>
        )}

        {filteredPortals.map((portal, rankIdx) => {
          const isSelected = portal.id === selectedPortalId;
          const isHovered = portal.id === hoveredPortalId;
          const tier = eyeTierColor(portal.eye_count, portal.pre_lit);

          return (
            <button
              key={portal.id}
              type="button"
              onClick={() => onSelectPortal(portal)}
              onMouseEnter={() => onHoverPortal(portal.id)}
              onMouseLeave={() => onHoverPortal(null)}
              className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer group ${
                isSelected
                  ? 'bg-teal-500/12 border-teal-400/60 shadow-[0_0_20px_rgba(20,184,166,0.12)]'
                  : isHovered
                  ? 'bg-[#172130] border-slate-600/80'
                  : 'bg-[#111824]/85 border-slate-800/80 hover:bg-[#151e2c] hover:border-slate-700/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] font-mono text-slate-500 w-5 shrink-0">
                    #{rankIdx + 1}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold inline-flex items-center gap-1 shrink-0 ${tier.badgeClass}`}
                  >
                    {portal.pre_lit && <Flame className="w-3 h-3 text-amber-300" />}
                    {portal.eye_count}/12
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/60 shrink-0">
                    R{portal.ring}
                  </span>
                  {portal.exact_guaranteed && (
                    <span title="100% terrain-independent exact chunk">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
                    </span>
                  )}
                </div>

                <span className="text-[11px] font-mono text-slate-400 shrink-0">
                  {Math.round(
                    sortBy === 'dist_spawn' ? portal.dist_spawn : portal.dist_origin
                  ).toLocaleString()}
                  m
                </span>
              </div>

              {/* Coordinates + Biome */}
              <div className="mt-1.5 flex items-center justify-between gap-2 pl-7">
                <span className="font-mono text-xs text-slate-200 group-hover:text-white">
                  {portal.portal_x}, {portal.portal_y}, {portal.portal_z}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 truncate max-w-[130px]">
                  <span
                    className="w-2 h-2 rounded-full shrink-0 border border-white/15"
                    style={{ backgroundColor: portal.biome_color }}
                  />
                  <span className="truncate">{portal.biome_name}</span>
                </span>
              </div>

              {/* 12-frame eye micro-strip */}
              <div className="mt-2 pl-7 flex items-center gap-[3px]">
                {Array.from({ length: 12 }).map((_, bit) => {
                  const lit = (portal.eye_mask & (1 << bit)) !== 0;
                  return (
                    <div
                      key={bit}
                      className={`h-1 flex-1 rounded-full transition ${
                        lit
                          ? portal.pre_lit
                            ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]'
                            : 'bg-teal-400'
                          : 'bg-slate-800'
                      }`}
                    />
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
};
