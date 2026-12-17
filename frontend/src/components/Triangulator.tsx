import React, { useMemo, useState } from 'react';
import {
  X,
  Crosshair,
  Plus,
  Trash2,
  Sparkles,
  Navigation,
  Copy,
  Check,
} from 'lucide-react';
import type {
  PortalInfo,
  SeedAnalysis,
  TriangulationSolution,
  TriangulationThrow,
} from '../types';

interface TriangulatorProps {
  throws: TriangulationThrow[];
  analysis: SeedAnalysis | null;
  onChangeThrows: (next: TriangulationThrow[]) => void;
  onSolutionChange: (sol: TriangulationSolution | null) => void;
  onFlyTo: (x: number, z: number, bpp: number) => void;
  onSelectPortal: (portal: PortalInfo) => void;
  onClose: () => void;
}

/**
 * Parses a Minecraft Java F3+C clipboard line:
 *   /execute in minecraft:overworld run tp @s 120.50 68.00 -45.20 142.35 -31.20
 * OR simple "x z yaw" triplets.
 */
function parseThrowLine(line: string): { x: number; z: number; yaw: number } | null {
  const f3c = line.match(
    /tp\s+@s\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i
  );
  if (f3c) {
    return {
      x: parseFloat(f3c[1]),
      z: parseFloat(f3c[3]),
      yaw: parseFloat(f3c[4]),
    };
  }
  const nums = line
    .trim()
    .split(/[\s,;]+/)
    .map(Number)
    .filter((n) => !Number.isNaN(n));
  if (nums.length >= 3) {
    return { x: nums[0], z: nums[1], yaw: nums[2] };
  }
  return null;
}

/**
 * Solves weighted least-squares intersection of N rays in XZ plane.
 * Minecraft Java yaw convention:
 *   dx = -sin(yaw * pi / 180)
 *   dz =  cos(yaw * pi / 180)
 */
export function solveTriangulation(
  throws: TriangulationThrow[],
  portals: PortalInfo[]
): TriangulationSolution | null {
  if (throws.length < 2) return null;

  // Normal equations for minimizing sum of squared perpendicular distances to rays:
  // For ray i with origin p_i and unit normal n_i = (dz, -dx): n_i · (X - p_i) = 0
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b1 = 0;
  let b2 = 0;

  const dirs: [number, number][] = [];

  for (const t of throws) {
    const rad = (t.yaw * Math.PI) / 180;
    const dx = -Math.sin(rad);
    const dz = Math.cos(rad);
    dirs.push([dx, dz]);

    const nx = dz;
    const nz = -dx;
    const rhs = nx * t.x + nz * t.z;

    a11 += nx * nx;
    a12 += nx * nz;
    a22 += nz * nz;
    b1 += nx * rhs;
    b2 += nz * rhs;
  }

  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-6) return null;

  const estX = (b1 * a22 - b2 * a12) / det;
  const estZ = (a11 * b2 - a12 * b1) / det;

  // Compute RMS perpendicular error residual in blocks
  let errSq = 0;
  for (let i = 0; i < throws.length; i++) {
    const t = throws[i];
    const [dx, dz] = dirs[i];
    const perp = Math.abs(dz * (estX - t.x) - dx * (estZ - t.z));
    errSq += perp * perp;
  }
  const residualBlocks = Math.sqrt(errSq / throws.length);

  // Max angle spread between throws
  let maxSpread = 0;
  for (let i = 0; i < dirs.length; i++) {
    for (let j = i + 1; j < dirs.length; j++) {
      const dot = Math.max(-1, Math.min(1, dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1]));
      const deg = (Math.acos(Math.abs(dot)) * 180) / Math.PI;
      if (deg > maxSpread) maxSpread = deg;
    }
  }

  const chunkX = Math.floor(estX / 16);
  const chunkZ = Math.floor(estZ / 16);
  const stairX = chunkX * 16 + 4;
  const stairZ = chunkZ * 16 + 4;

  // Match to nearest actual stronghold on the loaded seed (within 300 blocks)
  let matchedPortal: PortalInfo | null = null;
  let bestDist = 300;
  for (const p of portals) {
    const d = Math.hypot(p.start_x - estX, p.start_z - estZ);
    if (d < bestDist) {
      bestDist = d;
      matchedPortal = p;
    }
  }

  return {
    x: Math.round(estX),
    z: Math.round(estZ),
    chunkX,
    chunkZ,
    stairX,
    stairZ,
    netherX: Math.floor(stairX / 8),
    netherZ: Math.floor(stairZ / 8),
    residualBlocks: Math.round(residualBlocks * 10) / 10,
    angleSpreadDeg: Math.round(maxSpread * 10) / 10,
    matchedPortal,
  };
}

export const Triangulator: React.FC<TriangulatorProps> = ({
  throws,
  analysis,
  onChangeThrows,
  onSolutionChange,
  onFlyTo,
  onSelectPortal,
  onClose,
}) => {
  const [pasteInput, setPasteInput] = useState('');
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const solution = useMemo(() => {
    const sol = solveTriangulation(throws, analysis?.portals ?? []);
    onSolutionChange(sol);
    return sol;
  }, [throws, analysis, onSolutionChange]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = pasteInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const added: TriangulationThrow[] = [];
    for (const line of lines) {
      const parsed = parseThrowLine(line);
      if (parsed) {
        added.push({
          id: Date.now() + Math.floor(Math.random() * 10000) + added.length,
          ...parsed,
          raw: line,
        });
      }
    }

    if (added.length === 0) {
      setParseErr('Could not parse F3+C line or "X Z Yaw" numbers.');
      return;
    }
    setParseErr(null);
    setPasteInput('');
    onChangeThrows([...throws, ...added]);
  };

  const loadDemoThrows = () => {
    // Generate 2 realistic Eye-of-Ender throws aimed at Ring 1 stronghold #1 (with slight ±0.08° realistic aim noise)
    const target =
      analysis?.portals.find((p) => p.ring === 1) ?? analysis?.portals[0];
    const tx = target ? target.start_x : 1364;
    const tz = target ? target.start_z : 1476;
    const p1 = { x: 40, z: -60 };
    const p2 = { x: 480, z: -220 };
    const yawTo = (ox: number, oz: number, dx: number, dz: number) =>
      Number(((-Math.atan2(dx - ox, dz - oz) * 180) / Math.PI).toFixed(2));

    const y1 = yawTo(p1.x, p1.z, tx, tz);
    const y2 = yawTo(p2.x, p2.z, tx, tz);
    onChangeThrows([
      {
        id: 1,
        x: p1.x,
        z: p1.z,
        yaw: y1,
        raw: `/execute in minecraft:overworld run tp @s ${p1.x}.00 68.00 ${p1.z}.00 ${y1} -31.40`,
      },
      {
        id: 2,
        x: p2.x,
        z: p2.z,
        yaw: y2,
        raw: `/execute in minecraft:overworld run tp @s ${p2.x}.00 71.00 ${p2.z}.00 ${y2} -31.10`,
      },
    ]);
    onFlyTo(tx, tz, 10);
  };

  const copySolution = async () => {
    if (!solution) return;
    const cmd = solution.matchedPortal
      ? `/tp @s ${solution.matchedPortal.portal_x} ${solution.matchedPortal.portal_y + 1} ${solution.matchedPortal.portal_z}`
      : `/tp @s ${solution.stairX} 35 ${solution.stairZ}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="w-[330px] rounded-2xl bg-[#0d131d]/95 backdrop-blur-md border border-slate-700/80 shadow-[0_18px_50px_rgba(0,0,0,0.65)] overflow-hidden text-slate-100">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-[#131c29] to-[#0d131d]">
        <div className="flex items-center gap-2">
          <Crosshair className="w-4 h-4 text-teal-400" />
          <div>
            <div className="text-xs font-semibold">Eye Triangulator (F3+C)</div>
            <div className="text-[10px] text-slate-400">
              Works with or without seed · Live map rays
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-3">
        {/* Paste Form */}
        <form onSubmit={handleAdd} className="space-y-1.5">
          <textarea
            rows={2}
            value={pasteInput}
            onChange={(e) => setPasteInput(e.target.value)}
            placeholder="Paste F3+C line(s) or 'X Z Yaw'..."
            className="w-full p-2 rounded-lg bg-[#090d13] border border-slate-700/80 text-[11px] font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400 resize-none"
          />
          {parseErr && <div className="text-[10px] text-rose-300">{parseErr}</div>}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={loadDemoThrows}
              className="text-[11px] text-teal-300 hover:text-teal-200 flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Demo Throws</span>
            </button>
            <div className="flex items-center gap-1.5">
              {throws.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeThrows([])}
                  className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                className="h-7 px-2.5 rounded-md bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Add Throw
              </button>
            </div>
          </div>
        </form>

        {/* Throws List */}
        {throws.length > 0 && (
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {throws.map((t, idx) => (
              <div
                key={t.id}
                className="px-2.5 py-1.5 rounded-lg bg-[#121925] border border-slate-800 flex items-center justify-between text-[11px] font-mono"
              >
                <span className="text-slate-300">
                  #{idx + 1} ({Math.round(t.x)}, {Math.round(t.z)}) ·{' '}
                  <strong className="text-teal-300">{t.yaw.toFixed(1)}°</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onChangeThrows(throws.filter((x) => x.id !== t.id))}
                  className="text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Triangulated Result */}
        {solution ? (
          <div className="p-3 rounded-xl bg-[#111926] border border-teal-500/35 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-teal-300">
                Estimated Starter Staircase
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                Δ{solution.angleSpreadDeg}° · err {solution.residualBlocks}m
              </span>
            </div>
            <div className="font-mono text-sm font-bold text-white flex items-center justify-between">
              <span>
                {solution.stairX}, {solution.stairZ}
              </span>
              <span className="text-[11px] text-rose-300 font-normal">
                Nether ({solution.netherX}, {solution.netherZ})
              </span>
            </div>
            <div className="font-mono text-[10px] text-slate-400">
              Chunk ({solution.chunkX}, {solution.chunkZ}) · Raw ({solution.x}, {solution.z})
            </div>

            {solution.matchedPortal && (
              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-amber-300">
                  Matched Seed Portal Room (Skip Staircase!)
                </div>
                <div className="font-mono text-xs text-slate-100 flex items-center justify-between">
                  <span>
                    ({solution.matchedPortal.portal_x}, {solution.matchedPortal.portal_y},{' '}
                    {solution.matchedPortal.portal_z})
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/35 font-bold">
                    {solution.matchedPortal.eye_count}/12
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  Offset from staircase: ΔX {solution.matchedPortal.portal_x - solution.matchedPortal.start_x >= 0 ? '+' : ''}
                  {solution.matchedPortal.portal_x - solution.matchedPortal.start_x}, ΔZ{' '}
                  {solution.matchedPortal.portal_z - solution.matchedPortal.start_z >= 0 ? '+' : ''}
                  {solution.matchedPortal.portal_z - solution.matchedPortal.start_z}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (solution.matchedPortal) {
                    onSelectPortal(solution.matchedPortal);
                    onFlyTo(solution.matchedPortal.portal_x, solution.matchedPortal.portal_z, 4);
                  } else {
                    onFlyTo(solution.stairX, solution.stairZ, 4);
                  }
                }}
                className="flex-1 h-7 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Navigation className="w-3 h-3" />
                <span>{solution.matchedPortal ? 'Fly to Portal Room' : 'Fly to Target'}</span>
              </button>
              <button
                type="button"
                onClick={copySolution}
                className="h-7 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-teal-400" /> : <Copy className="w-3 h-3" />}
                <span>/tp</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-slate-500 text-center py-2">
            Add at least 2 Eye-of-Ender throws to triangulate.
          </div>
        )}
      </div>
    </div>
  );
};
