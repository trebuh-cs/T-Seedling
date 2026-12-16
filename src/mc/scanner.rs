use std::time::Instant;

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::mc::cubiomes::{
    biome_color, biome_name, collect_stronghold_candidates, fast_all_valid_stronghold_chunk,
    with_thread_generator,
};
use crate::mc::stronghold::StrongholdGenerator;
use crate::mc::{parse_seed, McVersion};

#[derive(Debug, Clone, Serialize)]
pub struct PortalInfo {
    pub id: usize,
    pub stronghold_index: usize,
    pub ring: i32,
    pub ring_index: i32,
    pub start_x: i32,
    pub start_z: i32,
    pub start_chunk_x: i32,
    pub start_chunk_z: i32,
    pub portal_x: i32,
    pub portal_y: i32,
    pub portal_z: i32,
    pub portal_chunk_x: i32,
    pub portal_chunk_z: i32,
    pub nether_x: i32,
    pub nether_z: i32,
    pub dist_origin: f64,
    pub dist_spawn: f64,
    pub eye_count: u8,
    pub eye_mask: u16,
    pub pre_lit: bool,
    pub chunks_spanned: u8,
    pub exact_guaranteed: bool,
    pub orientation: &'static str,
    pub piece_count: u16,
    pub biome_id: i32,
    pub biome_name: String,
    pub biome_color: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SeedSummary {
    pub total_portals: usize,
    pub max_eyes: u8,
    pub total_eyes: u32,
    pub avg_eyes: f64,
    pub pre_lit_count: usize,
    pub exact_count: usize,
    pub best_portal_id: Option<usize>,
    pub eye_distribution: [u32; 13],
}

#[derive(Debug, Clone, Serialize)]
pub struct SeedAnalysis {
    pub seed: String,
    pub seed_input: String,
    pub is_text_seed: bool,
    pub mc_version: String,
    pub spawn_x: i32,
    pub spawn_z: i32,
    pub spawn_biome: String,
    pub elapsed_ms: f64,
    pub summary: SeedSummary,
    pub portals: Vec<PortalInfo>,
}

/// Analyzes a single Minecraft seed: finds World Spawn + all 128 Strongholds + exact End Portals & Eyes of Ender.
/// Parallelizes all 128 stronghold biome snaps + spawn calculation across all CPU cores on MC >= 1.19.3!
pub fn analyze_seed_input(seed_input: &str, mc: McVersion) -> SeedAnalysis {
    let (seed, is_text_seed) = parse_seed(seed_input);
    analyze_seed(seed, seed_input, is_text_seed, mc)
}

pub fn analyze_seed(
    seed: i64,
    seed_input: &str,
    is_text_seed: bool,
    mc: McVersion,
) -> SeedAnalysis {
    let t0 = Instant::now();

    let ((spawn_x, spawn_z, spawn_biome_id), raw_strongholds) = if mc.supports_parallel_strongholds() {
        let candidates = collect_stronghold_candidates(mc, seed, 128);
        rayon::join(
            || {
                with_thread_generator(mc, seed, |g| {
                    let (sx, sz) = g.get_spawn();
                    let sb = g.get_biome_at(sx, 319, sz);
                    (sx, sz, sb)
                })
            },
            || {
                candidates
                    .par_iter()
                    .map(|cand| with_thread_generator(mc, seed, |g| g.snap_stronghold(cand, true)))
                    .collect::<Vec<_>>()
            },
        )
    } else {
        with_thread_generator(mc, seed, |g| {
            let (sx, sz) = g.get_spawn();
            let sb = g.get_biome_at(sx, 319, sz);
            let sh = g.find_strongholds(128);
            ((sx, sz, sb), sh)
        })
    };

    let mut portals: Vec<PortalInfo> = raw_strongholds
        .par_iter()
        .enumerate()
        .map_init(StrongholdGenerator::new, |sh_gen, (idx, sh)| {
            sh_gen.generate(seed, sh.chunk_x, sh.chunk_z, mc, false);
            let solved = sh_gen.solve_portal(seed, mc)?;

            let dist_origin =
                ((solved.portal_x as f64).hypot(solved.portal_z as f64) * 10.0).round() / 10.0;
            let dist_spawn = (((solved.portal_x - spawn_x) as f64)
                .hypot((solved.portal_z - spawn_z) as f64)
                * 10.0)
                .round()
                / 10.0;

            let rgb = biome_color(sh.biome_id);
            let color_hex = format!("#{:02x}{:02x}{:02x}", rgb[0], rgb[1], rgb[2]);

            Some(PortalInfo {
                id: idx + 1,
                stronghold_index: idx + 1,
                ring: sh.ring + 1,
                ring_index: sh.ring_index + 1,
                start_x: sh.block_x,
                start_z: sh.block_z,
                start_chunk_x: sh.chunk_x,
                start_chunk_z: sh.chunk_z,
                portal_x: solved.portal_x,
                portal_y: solved.portal_y,
                portal_z: solved.portal_z,
                portal_chunk_x: solved.portal_chunk_x,
                portal_chunk_z: solved.portal_chunk_z,
                nether_x: solved.portal_x.div_euclid(8),
                nether_z: solved.portal_z.div_euclid(8),
                dist_origin,
                dist_spawn,
                eye_count: solved.eye_count.min(12),
                eye_mask: solved.eye_mask,
                pre_lit: solved.pre_lit,
                chunks_spanned: solved.chunks_spanned,
                exact_guaranteed: solved.exact_guaranteed,
                orientation: solved.orientation.as_str(),
                piece_count: solved.piece_count,
                biome_id: sh.biome_id,
                biome_name: biome_name(mc, sh.biome_id),
                biome_color: color_hex,
            })
        })
        .flatten()
        .collect();

    // Sort by Eyes of Ender descending, then pre-lit, then exact, then closest to (0, 0)
    portals.sort_by(|a, b| {
        b.eye_count
            .cmp(&a.eye_count)
            .then_with(|| b.pre_lit.cmp(&a.pre_lit))
            .then_with(|| b.exact_guaranteed.cmp(&a.exact_guaranteed))
            .then_with(|| {
                a.dist_origin
                    .partial_cmp(&b.dist_origin)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });

    let mut dist_hist = [0u32; 13];
    let mut max_eyes = 0u8;
    let mut total_eyes = 0u32;
    let mut pre_lit_count = 0usize;
    let mut exact_count = 0usize;

    for p in &portals {
        dist_hist[p.eye_count as usize] += 1;
        if p.eye_count > max_eyes {
            max_eyes = p.eye_count;
        }
        total_eyes += p.eye_count as u32;
        if p.pre_lit {
            pre_lit_count += 1;
        }
        if p.exact_guaranteed {
            exact_count += 1;
        }
    }

    let total_portals = portals.len();
    let best_portal_id = portals.first().map(|p| p.id);
    let avg_eyes = if total_portals > 0 {
        ((total_eyes as f64 / total_portals as f64) * 100.0).round() / 100.0
    } else {
        0.0
    };

    let elapsed_ms = (t0.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;

    SeedAnalysis {
        seed: seed.to_string(),
        seed_input: seed_input.to_string(),
        is_text_seed,
        mc_version: mc.as_str().to_string(),
        spawn_x,
        spawn_z,
        spawn_biome: biome_name(mc, spawn_biome_id),
        elapsed_ms,
        summary: SeedSummary {
            total_portals,
            max_eyes,
            total_eyes,
            avg_eyes,
            pre_lit_count,
            exact_count,
            best_portal_id,
            eye_distribution: dist_hist,
        },
        portals,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ScanMode {
    /// Checks Ring 1 (3 strongholds per seed) with Turbo pre-filter + full Cubiomes verification!
    Ring1,
    /// Checks Rings 1-2 (9 strongholds per seed) with Turbo pre-filter + full Cubiomes verification!
    Rings1To2,
    /// Checks all 128 strongholds per seed with Turbo pre-filter + full Cubiomes verification!
    All128,
}

impl Default for ScanMode {
    fn default() -> Self {
        Self::Ring1
    }
}

impl ScanMode {
    pub fn max_strongholds(&self) -> usize {
        match self {
            Self::Ring1 => 3,
            Self::Rings1To2 => 9,
            Self::All128 => 128,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct BatchScanRequest {
    pub start_seed: Option<String>,
    pub count: usize,
    pub min_eyes: u8,
    #[serde(default)]
    pub mode: ScanMode,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub max_results: Option<usize>,
    #[serde(default)]
    pub only_exact: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatchScanHit {
    pub seed: String,
    pub max_eyes: u8,
    pub pre_lit: bool,
    pub exact_guaranteed: bool,
    pub portal_x: i32,
    pub portal_z: i32,
    pub ring: i32,
    pub dist_origin: f64,
    pub eye_mask: u16,
    pub high_eye_portals: u16,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatchScanResult {
    pub mc_version: String,
    pub mode: ScanMode,
    pub start_seed: String,
    pub seeds_scanned: usize,
    pub portals_evaluated: usize,
    pub elapsed_ms: f64,
    pub seeds_per_sec: f64,
    pub portals_per_sec: f64,
    pub total_matches: usize,
    pub hits: Vec<BatchScanHit>,
}

/// Ultra-fast multi-threaded batch scanner across thousands of seeds.
/// On MC >= 1.19.3, uses an all-valid-biomes fast pre-filter (~2 us/portal) followed by
/// full Cubiomes biome-snap verification on every candidate hit — achieving tens of thousands
/// of seeds/sec while guaranteeing every single returned hit is 100% vanilla-verified!
pub fn run_batch_scan(req: &BatchScanRequest) -> BatchScanResult {
    let t0 = Instant::now();
    let mc = req
        .mc_version
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();

    let count = req.count.clamp(1, 500_000);
    let max_strongholds = req.mode.max_strongholds();
    let max_results = req.max_results.unwrap_or(100).clamp(1, 1000);
    let min_eyes = req.min_eyes.min(12);
    let only_exact = req.only_exact;

    let start_seed: i64 = match req.start_seed.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => parse_seed(s).0,
        _ => fastrand::i64(..),
    };

    let use_turbo = mc.supports_parallel_strongholds();

    let mut hits: Vec<BatchScanHit> = (0..count)
        .into_par_iter()
        .map_init(StrongholdGenerator::new, |sh_gen, offset| {
            let seed = start_seed.wrapping_add(offset as i64);
            let mut best: Option<BatchScanHit> = None;
            let mut high_count = 0u16;

            if use_turbo {
                let candidates = collect_stronghold_candidates(mc, seed, max_strongholds);
                for cand in &candidates {
                    // Stage 1: ~2 microsecond all-valid-biomes fast candidate check (0 biome noise calls!)
                    let (fast_cx, fast_cz) = fast_all_valid_stronghold_chunk(cand);
                    sh_gen.generate(seed, fast_cx, fast_cz, mc, true);
                    let Some(fast_solved) = sh_gen.solve_portal(seed, mc) else {
                        continue;
                    };
                    if fast_solved.eye_count < min_eyes {
                        continue;
                    }
                    if only_exact && !fast_solved.exact_guaranteed {
                        continue;
                    }

                    // Stage 2: Full Cubiomes biome-snap verification on candidate hit!
                    let exact_sh = with_thread_generator(mc, seed, |g| g.snap_stronghold(cand, false));
                    let verified = if (exact_sh.chunk_x, exact_sh.chunk_z) == (fast_cx, fast_cz) {
                        fast_solved
                    } else {
                        sh_gen.generate(seed, exact_sh.chunk_x, exact_sh.chunk_z, mc, true);
                        let Some(v) = sh_gen.solve_portal(seed, mc) else {
                            continue;
                        };
                        if v.eye_count < min_eyes || (only_exact && !v.exact_guaranteed) {
                            continue;
                        }
                        v
                    };

                    high_count += 1;
                    let dist = ((verified.portal_x as f64).hypot(verified.portal_z as f64) * 10.0)
                        .round()
                        / 10.0;
                    let replace = match &best {
                        None => true,
                        Some(prev) => {
                            verified.eye_count > prev.max_eyes
                                || (verified.eye_count == prev.max_eyes && dist < prev.dist_origin)
                        }
                    };
                    if replace {
                        best = Some(BatchScanHit {
                            seed: seed.to_string(),
                            max_eyes: verified.eye_count,
                            pre_lit: verified.pre_lit,
                            exact_guaranteed: verified.exact_guaranteed,
                            portal_x: verified.portal_x,
                            portal_z: verified.portal_z,
                            ring: cand.ring + 1,
                            dist_origin: dist,
                            eye_mask: verified.eye_mask,
                            high_eye_portals: 0,
                        });
                    }
                }
            } else {
                let strongholds =
                    with_thread_generator(mc, seed, |g| g.find_strongholds(max_strongholds));
                for sh in &strongholds {
                    sh_gen.generate(seed, sh.chunk_x, sh.chunk_z, mc, true);
                    let Some(solved) = sh_gen.solve_portal(seed, mc) else {
                        continue;
                    };
                    if only_exact && !solved.exact_guaranteed {
                        continue;
                    }
                    if solved.eye_count >= min_eyes {
                        high_count += 1;
                        let dist = ((solved.portal_x as f64).hypot(solved.portal_z as f64) * 10.0)
                            .round()
                            / 10.0;
                        let replace = match &best {
                            None => true,
                            Some(prev) => {
                                solved.eye_count > prev.max_eyes
                                    || (solved.eye_count == prev.max_eyes && dist < prev.dist_origin)
                            }
                        };
                        if replace {
                            best = Some(BatchScanHit {
                                seed: seed.to_string(),
                                max_eyes: solved.eye_count,
                                pre_lit: solved.pre_lit,
                                exact_guaranteed: solved.exact_guaranteed,
                                portal_x: solved.portal_x,
                                portal_z: solved.portal_z,
                                ring: sh.ring + 1,
                                dist_origin: dist,
                                eye_mask: solved.eye_mask,
                                high_eye_portals: 0,
                            });
                        }
                    }
                }
            }

            best.map(|mut hit| {
                hit.high_eye_portals = high_count;
                hit
            })
        })
        .flatten()
        .collect();

    let total_matches = hits.len();
    hits.sort_by(|a, b| {
        b.max_eyes
            .cmp(&a.max_eyes)
            .then_with(|| b.pre_lit.cmp(&a.pre_lit))
            .then_with(|| {
                a.dist_origin
                    .partial_cmp(&b.dist_origin)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });
    hits.truncate(max_results);

    let elapsed_s = t0.elapsed().as_secs_f64().max(1e-9);
    let portals_evaluated = count * max_strongholds;

    BatchScanResult {
        mc_version: mc.as_str().to_string(),
        mode: req.mode,
        start_seed: start_seed.to_string(),
        seeds_scanned: count,
        portals_evaluated,
        elapsed_ms: (elapsed_s * 1000.0 * 100.0).round() / 100.0,
        seeds_per_sec: (count as f64 / elapsed_s).round(),
        portals_per_sec: (portals_evaluated as f64 / elapsed_s).round(),
        total_matches,
        hits,
    }
}
