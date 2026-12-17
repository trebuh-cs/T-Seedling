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

export type Dimension = 'overworld' | 'nether' | 'end';

export type StructureKind =
  | 'village'
  | 'ruined_portal'
  | 'desert_pyramid'
  | 'jungle_temple'
  | 'swamp_hut'
  | 'igloo'
  | 'outpost'
  | 'mansion'
  | 'monument'
  | 'ancient_city'
  | 'trail_ruins'
  | 'trial_chambers'
  | 'shipwreck'
  | 'ocean_ruin'
  | 'treasure'
  | 'fortress'
  | 'bastion'
  | 'ruined_portal_nether'
  | 'end_city'
  | 'end_gateway';

export interface StructureMeta {
  kind: StructureKind;
  label: string;
  short: string;
  color: string;
  dim: Dimension;
  defaultEnabled?: boolean;
}

export const STRUCTURE_CATALOG: StructureMeta[] = [
  // Overworld
  { kind: 'village', label: 'Village', short: 'V', color: '#facc15', dim: 'overworld', defaultEnabled: true },
  { kind: 'ruined_portal', label: 'Ruined Portal', short: 'RP', color: '#c084fc', dim: 'overworld', defaultEnabled: true },
  { kind: 'desert_pyramid', label: 'Desert Pyramid', short: 'DP', color: '#f59e0b', dim: 'overworld' },
  { kind: 'jungle_temple', label: 'Jungle Temple', short: 'JT', color: '#22c55e', dim: 'overworld' },
  { kind: 'swamp_hut', label: 'Swamp Hut', short: 'SH', color: '#84cc16', dim: 'overworld' },
  { kind: 'igloo', label: 'Igloo', short: 'IG', color: '#e0f2fe', dim: 'overworld' },
  { kind: 'outpost', label: 'Pillager Outpost', short: 'PO', color: '#f87171', dim: 'overworld' },
  { kind: 'mansion', label: 'Woodland Mansion', short: 'WM', color: '#b45309', dim: 'overworld', defaultEnabled: true },
  { kind: 'monument', label: 'Ocean Monument', short: 'OM', color: '#06b6d4', dim: 'overworld', defaultEnabled: true },
  { kind: 'ancient_city', label: 'Ancient City', short: 'AC', color: '#38bdf8', dim: 'overworld', defaultEnabled: true },
  { kind: 'trail_ruins', label: 'Trail Ruins', short: 'TR', color: '#fb923c', dim: 'overworld' },
  { kind: 'trial_chambers', label: 'Trial Chambers', short: 'TC', color: '#f97316', dim: 'overworld', defaultEnabled: true },
  { kind: 'shipwreck', label: 'Shipwreck', short: 'SW', color: '#a16207', dim: 'overworld' },
  { kind: 'ocean_ruin', label: 'Ocean Ruin', short: 'OR', color: '#0ea5e9', dim: 'overworld' },
  { kind: 'treasure', label: 'Buried Treasure', short: 'BT', color: '#fde047', dim: 'overworld' },
  // Nether
  { kind: 'fortress', label: 'Nether Fortress', short: 'NF', color: '#ef4444', dim: 'nether', defaultEnabled: true },
  { kind: 'bastion', label: 'Bastion Remnant', short: 'BR', color: '#f59e0b', dim: 'nether', defaultEnabled: true },
  { kind: 'ruined_portal_nether', label: 'Ruined Portal', short: 'RP', color: '#c084fc', dim: 'nether', defaultEnabled: true },
  // End
  { kind: 'end_city', label: 'End City', short: 'EC', color: '#e879f9', dim: 'end', defaultEnabled: true },
  { kind: 'end_gateway', label: 'End Gateway', short: 'GW', color: '#2dd4bf', dim: 'end', defaultEnabled: true },
];

export const STRUCTURE_META_MAP: Record<StructureKind, StructureMeta> = STRUCTURE_CATALOG.reduce(
  (acc, item) => {
    acc[item.kind] = item;
    return acc;
  },
  {} as Record<StructureKind, StructureMeta>
);

export interface StructureItem {
  kind: StructureKind;
  label: string;
  x: number;
  z: number;
  has_ship: boolean;
  fixed_gateway: boolean;
}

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
  dim: Dimension;
  chunk_x: number;
  chunk_z: number;
  nether_x: number;
  nether_z: number;
  overworld_x: number;
  overworld_z: number;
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

export interface GpuInfo {
  available: boolean;
  name: string;
  backend: string;
  device_type: string;
}

export type ScanMode = 'ring1' | 'rings1_to2' | 'all128';

export interface StructureRadiusFilter {
  structure: StructureKind;
  radius: number;
}

export interface HuntConfig {
  start_seed?: string;
  min_eyes: number;
  mode: ScanMode;
  mc_version: McVersion;
  only_exact: boolean;
  max_portal_dist?: number | null;
  required_overworld_structure?: StructureRadiusFilter | null;
  required_nether_structure?: StructureRadiusFilter | null;
  required_spawn_biome?: string | null;
  use_gpu: boolean;
  max_seeds?: number | null;
  max_hits?: number;
}

export type HuntState = 'idle' | 'running' | 'paused' | 'stopped' | 'completed';

export interface HuntHit {
  seed: string;
  max_eyes: number;
  pre_lit: boolean;
  exact_guaranteed: boolean;
  portal_x: number;
  portal_y: number;
  portal_z: number;
  ring: number;
  dist_origin: number;
  eye_mask: number;
  spawn_biome: string | null;
  matched_notes: string[];
  via_gpu: boolean;
}

export interface HuntSnapshot {
  state: HuntState;
  job_id: number;
  mc_version: string;
  using_gpu: boolean;
  gpu_info: GpuInfo;
  seeds_scanned: number;
  portals_evaluated: number;
  elapsed_ms: number;
  seeds_per_sec: number;
  portals_per_sec: number;
  total_hits: number;
  hits: HuntHit[];
}

export interface BoundingBox {
  min_x: number;
  min_y: number;
  min_z: number;
  max_x: number;
  max_y: number;
  max_z: number;
}

export interface BlueprintChest {
  x: number;
  y: number;
  z: number;
  kind: string;
}

export interface BlueprintPiece {
  index: number;
  piece_type: string;
  label: string;
  bb: BoundingBox;
  orientation: string;
  depth: number;
  parent_index: number | null;
  is_start: boolean;
  is_portal_room: boolean;
  on_portal_path: boolean;
  chests: BlueprintChest[];
}

export interface StrongholdBlueprint {
  seed: string;
  mc_version: string;
  start_chunk_x: number;
  start_chunk_z: number;
  start_x: number;
  start_y: number;
  start_z: number;
  portal_x: number;
  portal_y: number;
  portal_z: number;
  eye_count: number;
  eye_mask: number;
  pre_lit: boolean;
  exact_guaranteed: boolean;
  bounds: BoundingBox;
  total_pieces: number;
  total_libraries: number;
  total_chests: number;
  path_indices: number[];
  pieces: BlueprintPiece[];
}

export interface VaultEntry {
  id: string;
  seed: string;
  seed_input: string;
  mc_version: string;
  label: string;
  tags: string[];
  notes: string;
  max_eyes: number;
  pre_lit: boolean;
  avg_eyes: number;
  spawn_x: number;
  spawn_z: number;
  spawn_biome: string;
  best_portal_x: number;
  best_portal_y: number;
  best_portal_z: number;
  best_portal_ring: number;
  best_portal_dist: number;
  best_portal_biome: string;
  best_eye_mask: number;
  ring1_best_eyes: number;
  ring1_closest_dist: number;
  eye_distribution: number[];
  saved_at: number;
}

export interface TriangulationThrow {
  id: number;
  x: number;
  z: number;
  yaw: number; // Minecraft Java yaw in degrees (0=South +Z, 90=West -X, -90=East +X, 180=North -Z)
  raw?: string;
}

export interface TriangulationSolution {
  x: number;
  z: number;
  chunkX: number;
  chunkZ: number;
  stairX: number;
  stairZ: number;
  netherX: number;
  netherZ: number;
  residualBlocks: number;
  angleSpreadDeg: number;
  matchedPortal: PortalInfo | null;
}

export interface MapLayers {
  portals: boolean;
  rings: boolean;
  grid: boolean;
  spawn: boolean;
  borders: boolean;
  portalLabels: boolean;
  slimeChunks: boolean;
  netherLinkedPortals: boolean;
}

export type PortalSortKey = 'eyes' | 'dist_spawn' | 'dist_origin' | 'ring';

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

/** Convert SeedAnalysis to a VaultEntry ready to persist */
export function analysisToVaultEntry(analysis: SeedAnalysis, label?: string): VaultEntry {
  const best = analysis.portals[0];
  const r1 = analysis.portals.filter((p) => p.ring === 1);
  const ring1BestEyes = r1.reduce((m, p) => Math.max(m, p.eye_count), 0);
  const ring1Closest = r1.reduce((m, p) => Math.min(m, p.dist_origin), Infinity);

  return {
    id: `${analysis.seed}_${analysis.mc_version}`,
    seed: analysis.seed,
    seed_input: analysis.seed_input,
    mc_version: analysis.mc_version,
    label: label || (analysis.is_text_seed ? analysis.seed_input : `Seed ${analysis.seed}`),
    tags: best?.pre_lit ? ['12-eye', 'pre-lit'] : best && best.eye_count >= 7 ? [`${best.eye_count}-eye`] : [],
    notes: '',
    max_eyes: analysis.summary.max_eyes,
    pre_lit: analysis.summary.pre_lit_count > 0,
    avg_eyes: analysis.summary.avg_eyes,
    spawn_x: analysis.spawn_x,
    spawn_z: analysis.spawn_z,
    spawn_biome: analysis.spawn_biome,
    best_portal_x: best?.portal_x ?? 0,
    best_portal_y: best?.portal_y ?? 0,
    best_portal_z: best?.portal_z ?? 0,
    best_portal_ring: best?.ring ?? 1,
    best_portal_dist: best?.dist_origin ?? 0,
    best_portal_biome: best?.biome_name ?? 'Unknown',
    best_eye_mask: best?.eye_mask ?? 0,
    ring1_best_eyes: ring1BestEyes,
    ring1_closest_dist: Number.isFinite(ring1Closest) ? ring1Closest : 0,
    eye_distribution: analysis.summary.eye_distribution,
    saved_at: Math.floor(Date.now() / 1000),
  };
}
