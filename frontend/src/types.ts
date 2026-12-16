export type McVersion =
  | '1.21.4'
  | '1.21.1'
  | '1.20.6'
  | '1.19.4'
  | '1.19.2'
  | '1.18.2'
  | '1.16.1';

export const MC_VERSIONS: McVersion[] = [
  '1.21.4',
  '1.21.1',
  '1.20.6',
  '1.19.4',
  '1.19.2',
  '1.18.2',
  '1.16.1',
];

export interface PortalInfo {
  id: number;
  stronghold_index: number;
  ring: number;
  ring_index: number;
  start_x: number;
  start_z: number;
  start_chunk_x: number;
  start_chunk_z: number;
  portal_x: number;
  portal_y: number;
  portal_z: number;
  portal_chunk_x: number;
  portal_chunk_z: number;
  nether_x: number;
  nether_z: number;
  dist_origin: number;
  dist_spawn: number;
  eye_count: number;
  eye_mask: number;
  pre_lit: boolean;
  chunks_spanned: number;
  exact_guaranteed: boolean;
  orientation: 'North' | 'South' | 'West' | 'East';
  piece_count: number;
  biome_id: number;
  biome_name: string;
  biome_color: string;
}

export interface SeedSummary {
  total_portals: number;
  max_eyes: number;
  total_eyes: number;
  avg_eyes: number;
  pre_lit_count: number;
  exact_count: number;
  best_portal_id: number | null;
  eye_distribution: number[];
}

export interface SeedAnalysis {
  seed: string;
  seed_input: string;
  is_text_seed: boolean;
  mc_version: string;
  spawn_x: number;
  spawn_z: number;
  spawn_biome: string;
  elapsed_ms: number;
  summary: SeedSummary;
  portals: PortalInfo[];
}

export interface BiomePointResponse {
  x: number;
  z: number;
  chunk_x: number;
  chunk_z: number;
  nether_x: number;
  nether_z: number;
  biome_id: number;
  biome_name: string;
  biome_color: string;
}

export interface PresetSeed {
  label: string;
  seed: string;
  mc: string;
  badge: string;
  description: string;
}

export type ScanMode = 'ring1' | 'rings1_to2' | 'all128';

export interface BatchScanRequest {
  start_seed?: string;
  count: number;
  min_eyes: number;
  mode: ScanMode;
  mc_version: McVersion;
  max_results?: number;
  only_exact?: boolean;
}

export interface BatchScanHit {
  seed: string;
  max_eyes: number;
  pre_lit: boolean;
  exact_guaranteed: boolean;
  portal_x: number;
  portal_z: number;
  ring: number;
  dist_origin: number;
  eye_mask: number;
  high_eye_portals: number;
}

export interface BatchScanResult {
  mc_version: string;
  mode: ScanMode;
  start_seed: string;
  seeds_scanned: number;
  portals_evaluated: number;
  elapsed_ms: number;
  seeds_per_sec: number;
  portals_per_sec: number;
  total_matches: number;
  hits: BatchScanHit[];
}

export interface MapLayers {
  portals: boolean;
  rings: boolean;
  grid: boolean;
  spawn: boolean;
  borders: boolean;
  portalLabels: boolean;
}

export type PortalSortKey = 'eyes' | 'dist_spawn' | 'dist_origin' | 'ring';

/** Eye count tier color helper used across both map markers and portal list badges */
export function eyeTierColor(eyes: number, preLit: boolean): {
  fill: string;
  stroke: string;
  glow: string;
  badgeClass: string;
  textClass: string;
} {
  if (preLit || eyes >= 12) {
    return {
      fill: '#fbbf24',
      stroke: '#fef3c7',
      glow: 'rgba(251, 191, 36, 0.75)',
      badgeClass: 'bg-amber-400/20 text-amber-300 border-amber-400/50',
      textClass: 'text-amber-300',
    };
  }
  if (eyes >= 6) {
    return {
      fill: '#f59e0b',
      stroke: '#fde68a',
      glow: 'rgba(245, 158, 11, 0.55)',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      textClass: 'text-amber-300',
    };
  }
  if (eyes >= 4) {
    return {
      fill: '#2dd4bf',
      stroke: '#ccfbf1',
      glow: 'rgba(45, 212, 191, 0.55)',
      badgeClass: 'bg-teal-400/15 text-teal-300 border-teal-400/40',
      textClass: 'text-teal-300',
    };
  }
  if (eyes >= 2) {
    return {
      fill: '#38bdf8',
      stroke: '#e0f2fe',
      glow: 'rgba(56, 189, 248, 0.35)',
      badgeClass: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
      textClass: 'text-sky-300',
    };
  }
  return {
    fill: '#64748b',
    stroke: '#cbd5e1',
    glow: 'rgba(100, 116, 139, 0.25)',
    badgeClass: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
    textClass: 'text-slate-400',
  };
}
