import React, { useState } from 'react';
import {
  X,
  Copy,
  Check,
  Navigation,
  ShieldCheck,
  AlertTriangle,
  Flame,
  Crosshair,
  Map,
} from 'lucide-react';
import { eyeTierColor, type PortalInfo } from '../types';

interface PortalDetailProps {
  portal: PortalInfo;
  onClose: () => void;
  onFocusMap: (portal: PortalInfo) => void;
  onOpenBlueprint: (portal: PortalInfo) => void;
}

/**
 * 5x5 grid mapping of Minecraft's 12 End Portal Frame blocks around the 3x3 portal pit.
 * Local PortalRoom coordinates:
 *   Top row (z=8, entrance):   hasEye[0]=(4,8), [1]=(5,8), [2]=(6,8)
 *   Bottom row (z=12, far):    hasEye[3]=(4,12), [4]=(5,12), [5]=(6,12)
 *   Left col (x=3):            hasEye[6]=(3,9), [7]=(3,10), [8]=(3,11)
 *   Right col (x=7):           hasEye[9]=(7,9), [10]=(7,10), [11]=(7,11)
 */
const FRAME_GRID: (number | 'void' | null)[][] = [
  [null, 0, 1, 2, null],
  [6, 'void', 'void', 'void', 9],
  [7, 'void', 'void', 'void', 10],
  [8, 'void', 'void', 'void', 11],
  [null, 3, 4, 5, null],
];

export const PortalDetail: React.FC<PortalDetailProps> = ({
  portal,
  onClose,
  onFocusMap,
  onOpenBlueprint,
}) => {
  const [copiedKey, setCopiedKey] = useState<'tp' | 'nether' | null>(null);
  const tier = eyeTierColor(portal.eye_count, portal.pre_lit);

  const copyText = async (text: string, key: 'tp' | 'nether') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Fallback ignored
    }
  };

  const tpCmd = `/tp @s ${portal.portal_x} ${portal.portal_y + 1} ${portal.portal_z}`;
  const netherCmd = `/tp @s ${portal.nether_x} 64 ${portal.nether_z}`;

  return (
    <div className="w-[340px] rounded-2xl bg-[#0e141d]/95 backdrop-blur-md border border-slate-700/80 shadow-[0_18px_50px_rgba(0,0,0,0.6)] overflow-hidden text-slate-100">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800/90 flex items-center justify-between gap-2 bg-gradient-to-r from-[#131c28] to-[#0e141d]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold flex items-center gap-1 ${tier.badgeClass}`}
          >
            {portal.pre_lit && <Flame className="w-3.5 h-3.5 text-amber-300" />}
            <span>{portal.eye_count}/12</span>
          </div>
          <div className="truncate">
            <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <span>Stronghold #{portal.stronghold_index}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 border border-slate-700">
                Ring {portal.ring}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
              <span
                className="w-2 h-2 rounded-full shrink-0 border border-white/20"
                style={{ backgroundColor: portal.biome_color }}
              />
              <span className="truncate">{portal.biome_name}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onFocusMap(portal)}
            title="Center map on portal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-teal-300 hover:bg-slate-800/80 transition cursor-pointer"
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close inspector"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3.5">
        {/* Visual End Portal Frame Diagram + Quick Metrics */}
        <div className="flex items-center gap-4">
          <div
            className="p-2.5 rounded-xl bg-[#090d13] border border-slate-800/90 shrink-0"
            title="Exact 12-frame End Portal Eye layout (room local orientation)"
          >
            <div className="grid grid-cols-5 gap-1">
              {FRAME_GRID.flatMap((row, rIdx) =>
                row.map((cell, cIdx) => {
                  const key = `${rIdx}-${cIdx}`;
                  if (cell === null) {
                    return <div key={key} className="w-5 h-5" />;
                  }
                  if (cell === 'void') {
                    return (
                      <div
                        key={key}
                        className={`w-5 h-5 rounded-[3px] ${
                          portal.pre_lit
                            ? 'bg-gradient-to-br from-teal-950 via-emerald-900 to-cyan-950 border border-teal-400/50 shadow-[inset_0_0_8px_rgba(45,212,191,0.7)]'
                            : 'bg-slate-950/90 border border-slate-800/60'
                        }`}
                      />
                    );
                  }
                  const hasEye = (portal.eye_mask & (1 << cell)) !== 0;
                  return (
                    <div
                      key={key}
                      title={`Frame #${cell + 1}: ${hasEye ? 'Eye of Ender present' : 'Empty'}`}
                      className={`w-5 h-5 rounded-[4px] flex items-center justify-center border transition ${
                        hasEye
                          ? 'bg-[#2a3f3a] border-teal-400/70 shadow-[0_0_8px_rgba(45,212,191,0.45)]'
                          : 'bg-[#1c242d] border-slate-700/80'
                      }`}
                    >
                      {hasEye ? (
                        <div className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-emerald-300 via-teal-400 to-teal-700 ring-1 ring-teal-200/70" />
                      ) : (
                        <div className="w-2 h-2 rounded-[2px] bg-[#0e1319] border border-slate-800" />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">
                Portal Center
              </div>
              <div className="font-mono text-sm font-semibold text-slate-100 mt-0.5">
                {portal.portal_x}, {portal.portal_y}, {portal.portal_z}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg bg-[#131b26] border border-slate-800/90 px-2 py-1.5">
                <div className="text-[10px] text-slate-400">From Spawn</div>
                <div className="font-mono font-semibold text-slate-200">
                  {Math.round(portal.dist_spawn).toLocaleString()}m
                </div>
              </div>
              <div className="rounded-lg bg-[#131b26] border border-slate-800/90 px-2 py-1.5">
                <div className="text-[10px] text-slate-400">From (0, 0)</div>
                <div className="font-mono font-semibold text-slate-200">
                  {Math.round(portal.dist_origin).toLocaleString()}m
                </div>
              </div>
            </div>

            {/* Accuracy status */}
            <div
              title={
                portal.exact_guaranteed
                  ? 'No earlier stronghold room intersects the portal chunk — eye count is 100% terrain-independent and guaranteed exact.'
                  : 'An earlier stronghold room shares the portal chunk. Simulated assuming solid rock; a cave carving that prior room could shift RNG.'
              }
              className={`inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md border ${
                portal.exact_guaranteed
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              {portal.exact_guaranteed ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>100% Exact Chunk</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Shared Chunk (Est.)</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Technical Details Grid */}
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div className="rounded-lg bg-[#131b26]/80 border border-slate-800/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Nether Link</div>
            <div className="font-mono text-rose-300 font-medium">
              {portal.nether_x}, {portal.nether_z}
            </div>
          </div>
          <div className="rounded-lg bg-[#131b26]/80 border border-slate-800/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Portal Chunk</div>
            <div className="font-mono text-slate-200 font-medium">
              {portal.portal_chunk_x}, {portal.portal_chunk_z}
            </div>
          </div>
          <div className="rounded-lg bg-[#131b26]/80 border border-slate-800/80 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Layout</div>
            <div className="font-mono text-slate-200 font-medium">
              {portal.piece_count} pcs · {portal.orientation[0]}
            </div>
          </div>
        </div>

        {/* Copy Actions */}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => copyText(tpCmd, 'tp')}
            className="flex-1 h-8 px-3 rounded-lg bg-teal-500 hover:bg-teal-400 active:bg-teal-600 text-slate-950 font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copiedKey === 'tp' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copied /tp!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy /tp Command</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => copyText(netherCmd, 'nether')}
            title={`Copy Nether ${netherCmd}`}
            className="h-8 px-2.5 rounded-lg bg-[#16202e] hover:bg-[#1e2c3e] border border-slate-700/80 text-slate-200 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
          >
            {copiedKey === 'nether' ? (
              <Check className="w-3.5 h-3.5 text-teal-400" />
            ) : (
              <Navigation className="w-3.5 h-3.5 text-rose-400" />
            )}
            <span>Nether</span>
          </button>
        </div>

        {/* Open Stronghold Blueprint */}
        <button
          type="button"
          onClick={() => onOpenBlueprint(portal)}
          className="w-full h-8 px-3 rounded-lg bg-[#131d2b] hover:bg-[#1a283b] border border-teal-500/35 text-teal-200 font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Map className="w-3.5 h-3.5 text-teal-300" />
          <span>Inspect Stronghold Blueprint (2D / 3D)</span>
        </button>
      </div>
    </div>
  );
};
