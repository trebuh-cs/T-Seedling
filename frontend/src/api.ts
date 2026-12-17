import type {
  BiomePointResponse,
  Dimension,
  GpuInfo,
  HuntConfig,
  HuntSnapshot,
  McVersion,
  PresetSeed,
  SeedAnalysis,
  StrongholdBlueprint,
  StructureItem,
  StructureKind,
  VaultEntry,
} from './types';

export async function fetchAnalysis(
  seed: string,
  mc: McVersion,
  signal?: AbortSignal
): Promise<SeedAnalysis> {
  const params = new URLSearchParams({ seed, mc });
  const res = await fetch(`/api/analyze?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Analysis failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

export async function fetchBiomeAt(
  seed: string,
  mc: McVersion,
  dim: Dimension,
  x: number,
  z: number,
  signal?: AbortSignal
): Promise<BiomePointResponse> {
  const params = new URLSearchParams({
    seed,
    mc,
    dim,
    x: String(Math.round(x)),
    z: String(Math.round(z)),
  });
  const res = await fetch(`/api/biome?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Biome lookup failed (${res.status})`);
  }
  return res.json();
}

export async function fetchStructures(
  seed: string,
  mc: McVersion,
  dim: Dimension,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  types: StructureKind[],
  signal?: AbortSignal
): Promise<StructureItem[]> {
  if (types.length === 0) return [];
  const params = new URLSearchParams({
    seed,
    mc,
    dim,
    min_x: String(Math.floor(minX)),
    min_z: String(Math.floor(minZ)),
    max_x: String(Math.ceil(maxX)),
    max_z: String(Math.ceil(maxZ)),
    types: types.join(','),
  });
  const res = await fetch(`/api/structures?${params.toString()}`, { signal });
  if (!res.ok) return [];
  const data = await res.json();
  return data.structures ?? [];
}

export async function fetchSlimeChunks(
  seed: string,
  cx0: number,
  cz0: number,
  cx1: number,
  cz1: number,
  signal?: AbortSignal
): Promise<[number, number][]> {
  const params = new URLSearchParams({
    seed,
    cx0: String(cx0),
    cz0: String(cz0),
    cx1: String(cx1),
    cz1: String(cz1),
  });
  const res = await fetch(`/api/slime?${params.toString()}`, { signal });
  if (!res.ok) return [];
  const data = await res.json();
  return data.chunks ?? [];
}

export async function fetchBlueprint(
  seed: string,
  mc: McVersion,
  chunkX: number,
  chunkZ: number,
  signal?: AbortSignal
): Promise<StrongholdBlueprint> {
  const params = new URLSearchParams({
    seed,
    mc,
    chunk_x: String(chunkX),
    chunk_z: String(chunkZ),
  });
  const res = await fetch(`/api/stronghold?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Blueprint fetch failed (${res.status})`);
  }
  return res.json();
}

export async function fetchPresets(): Promise<PresetSeed[]> {
  const res = await fetch('/api/presets');
  if (!res.ok) return [];
  return res.json();
}

export async function fetchGpuInfo(): Promise<GpuInfo> {
  const res = await fetch('/api/gpu/info');
  if (!res.ok) {
    return { available: false, name: 'Unavailable', backend: 'CPU', device_type: 'Cpu' };
  }
  return res.json();
}

// --- Streaming Seed Hunter API ---

export async function startHunt(cfg: HuntConfig): Promise<HuntSnapshot> {
  const res = await fetch('/api/hunt/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cfg),
  });
  if (!res.ok) throw new Error(`Hunt start failed (${res.status})`);
  return res.json();
}

export async function pauseHunt(): Promise<HuntSnapshot> {
  const res = await fetch('/api/hunt/pause', { method: 'POST' });
  return res.json();
}

export async function resumeHunt(): Promise<HuntSnapshot> {
  const res = await fetch('/api/hunt/resume', { method: 'POST' });
  return res.json();
}

export async function stopHunt(): Promise<HuntSnapshot> {
  const res = await fetch('/api/hunt/stop', { method: 'POST' });
  return res.json();
}

// --- Seed Vault API ---

export async function fetchVault(): Promise<VaultEntry[]> {
  const res = await fetch('/api/vault');
  if (!res.ok) return [];
  return res.json();
}

export async function saveVaultEntry(entry: VaultEntry): Promise<VaultEntry> {
  const res = await fetch('/api/vault', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
  if (!res.ok) throw new Error(`Save failed (${res.status})`);
  return res.json();
}

export async function updateVaultEntry(
  id: string,
  patch: { label?: string; tags?: string[]; notes?: string }
): Promise<VaultEntry> {
  const res = await fetch(`/api/vault/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`Update failed (${res.status})`);
  return res.json();
}

export async function deleteVaultEntry(id: string): Promise<void> {
  await fetch(`/api/vault/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function tileUrl(
  seed: string,
  mc: McVersion,
  dim: Dimension,
  scale: number,
  tx: number,
  tz: number,
  borders: boolean,
  size = 256
): string {
  const params = new URLSearchParams({
    seed,
    mc,
    dim,
    scale: String(scale),
    tx: String(tx),
    tz: String(tz),
    size: String(size),
    borders: borders ? '1' : '0',
  });
  return `/api/tile?${params.toString()}`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
