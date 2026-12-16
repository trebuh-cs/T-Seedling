import type {
  BatchScanRequest,
  BatchScanResult,
  BiomePointResponse,
  McVersion,
  PresetSeed,
  SeedAnalysis,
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
  x: number,
  z: number,
  signal?: AbortSignal
): Promise<BiomePointResponse> {
  const params = new URLSearchParams({
    seed,
    mc,
    x: String(Math.round(x)),
    z: String(Math.round(z)),
  });
  const res = await fetch(`/api/biome?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Biome lookup failed (${res.status})`);
  }
  return res.json();
}

export async function fetchPresets(): Promise<PresetSeed[]> {
  const res = await fetch('/api/presets');
  if (!res.ok) return [];
  return res.json();
}

export async function runBatchScan(req: BatchScanRequest): Promise<BatchScanResult> {
  const res = await fetch('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    throw new Error(`Batch scan failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

export function tileUrl(
  seed: string,
  mc: McVersion,
  scale: number,
  tx: number,
  tz: number,
  borders: boolean,
  size = 256
): string {
  const params = new URLSearchParams({
    seed,
    mc,
    scale: String(scale),
    tx: String(tx),
    tz: String(tz),
    size: String(size),
    borders: borders ? '1' : '0',
  });
  return `/api/tile?${params.toString()}`;
}
