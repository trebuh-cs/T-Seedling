use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

use crate::mc::cubiomes::{
    biome_name, biome_raw_name, collect_stronghold_candidates, fast_all_valid_stronghold_chunk,
    with_thread_generator, with_thread_generator_dim, StrongholdCandidate,
};
use crate::mc::gpu_hunter::{global_gpu_engine, gpu_info, GpuInfo, GpuLayoutInput};
use crate::mc::scanner::ScanMode;
use crate::mc::stronghold::StrongholdGenerator;
use crate::mc::{parse_seed, Dimension, McVersion, StructureKind};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct StructureRadiusFilter {
    pub structure: StructureKind,
    pub radius: i32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct HuntConfig {
    pub start_seed: Option<String>,
    pub min_eyes: u8,
    #[serde(default)]
    pub mode: ScanMode,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub only_exact: bool,
    #[serde(default)]
    pub max_portal_dist: Option<i32>,
    #[serde(default)]
    pub required_overworld_structure: Option<StructureRadiusFilter>,
    #[serde(default)]
    pub required_nether_structure: Option<StructureRadiusFilter>,
    #[serde(default)]
    pub required_spawn_biome: Option<String>,
    #[serde(default)]
    pub use_gpu: bool,
    /// Optional stop cap (None or 0 = continuous streaming until stopped/paused).
    #[serde(default)]
    pub max_seeds: Option<u64>,
    #[serde(default)]
    pub max_hits: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum HuntState {
    Idle,
    Running,
    Paused,
    Stopped,
    Completed,
}

#[derive(Debug, Clone, Serialize)]
pub struct HuntHit {
    pub seed: String,
    pub max_eyes: u8,
    pub pre_lit: bool,
    pub exact_guaranteed: bool,
    pub portal_x: i32,
    pub portal_y: i32,
    pub portal_z: i32,
    pub ring: i32,
    pub dist_origin: f64,
    pub eye_mask: u16,
    pub spawn_biome: Option<String>,
    pub matched_notes: Vec<String>,
    pub via_gpu: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct HuntSnapshot {
    pub state: HuntState,
    pub job_id: u64,
    pub mc_version: String,
    pub using_gpu: bool,
    pub gpu_info: GpuInfo,
    pub seeds_scanned: u64,
    pub portals_evaluated: u64,
    pub elapsed_ms: f64,
    pub seeds_per_sec: f64,
    pub portals_per_sec: f64,
    pub total_hits: usize,
    pub hits: Vec<HuntHit>,
}

struct ActiveJob {
    stop_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
}

pub struct HunterManager {
    snapshot: Arc<Mutex<HuntSnapshot>>,
    active: Mutex<Option<ActiveJob>>,
    next_job_id: AtomicU64,
    tx: broadcast::Sender<HuntSnapshot>,
}

impl HunterManager {
    pub fn new() -> Self {
        let (tx, _) = broadcast::channel(64);
        let init = HuntSnapshot {
            state: HuntState::Idle,
            job_id: 0,
            mc_version: McVersion::default().as_str().to_string(),
            using_gpu: false,
            gpu_info: gpu_info(),
            seeds_scanned: 0,
            portals_evaluated: 0,
            elapsed_ms: 0.0,
            seeds_per_sec: 0.0,
            portals_per_sec: 0.0,
            total_hits: 0,
            hits: Vec::new(),
        };
        Self {
            snapshot: Arc::new(Mutex::new(init)),
            active: Mutex::new(None),
            next_job_id: AtomicU64::new(1),
            tx,
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<HuntSnapshot> {
        self.tx.subscribe()
    }

    pub fn snapshot(&self) -> HuntSnapshot {
        self.snapshot.lock().clone()
    }

    pub fn stop(&self) -> HuntSnapshot {
        if let Some(job) = self.active.lock().take() {
            job.stop_flag.store(true, Ordering::SeqCst);
            job.pause_flag.store(false, Ordering::SeqCst);
        }
        let snap = {
            let mut s = self.snapshot.lock();
            if matches!(s.state, HuntState::Running | HuntState::Paused) {
                s.state = HuntState::Stopped;
            }
            s.clone()
        };
        let _ = self.tx.send(snap.clone());
        snap
    }

    pub fn pause(&self) -> HuntSnapshot {
        if let Some(job) = self.active.lock().as_ref() {
            job.pause_flag.store(true, Ordering::SeqCst);
        }
        let snap = {
            let mut s = self.snapshot.lock();
            if s.state == HuntState::Running {
                s.state = HuntState::Paused;
            }
            s.clone()
        };
        let _ = self.tx.send(snap.clone());
        snap
    }

    pub fn resume(&self) -> HuntSnapshot {
        if let Some(job) = self.active.lock().as_ref() {
            job.pause_flag.store(false, Ordering::SeqCst);
        }
        let snap = {
            let mut s = self.snapshot.lock();
            if s.state == HuntState::Paused {
                s.state = HuntState::Running;
            }
            s.clone()
        };
        let _ = self.tx.send(snap.clone());
        snap
    }

    pub fn start(&self, cfg: HuntConfig) -> HuntSnapshot {
        // Cancel any previous running job
        if let Some(prev) = self.active.lock().take() {
            prev.stop_flag.store(true, Ordering::SeqCst);
            prev.pause_flag.store(false, Ordering::SeqCst);
        }

        let job_id = self.next_job_id.fetch_add(1, Ordering::SeqCst);
        let stop_flag = Arc::new(AtomicBool::new(false));
        let pause_flag = Arc::new(AtomicBool::new(false));

        let mc = cfg
            .mc_version
            .as_deref()
            .map(McVersion::from_str_loose)
            .unwrap_or_default();
        let ginfo = gpu_info();
        let using_gpu = cfg.use_gpu && ginfo.available && mc.supports_parallel_strongholds();

        let snap = {
            let mut s = self.snapshot.lock();
            *s = HuntSnapshot {
                state: HuntState::Running,
                job_id,
                mc_version: mc.as_str().to_string(),
                using_gpu,
                gpu_info: ginfo,
                seeds_scanned: 0,
                portals_evaluated: 0,
                elapsed_ms: 0.0,
                seeds_per_sec: 0.0,
                portals_per_sec: 0.0,
                total_hits: 0,
                hits: Vec::new(),
            };
            s.clone()
        };

        *self.active.lock() = Some(ActiveJob {
            stop_flag: stop_flag.clone(),
            pause_flag: pause_flag.clone(),
        });
        let _ = self.tx.send(snap.clone());

        let snapshot_arc = self.snapshot.clone();
        let tx = self.tx.clone();

        std::thread::Builder::new()
            .name(format!("t-seedling-hunter-{job_id}"))
            .spawn(move || {
                run_hunt_loop(
                    job_id,
                    cfg,
                    mc,
                    using_gpu,
                    stop_flag,
                    pause_flag,
                    snapshot_arc,
                    tx,
                );
            })
            .expect("spawn hunter thread");

        snap
    }
}

fn check_extra_filters(
    seed: i64,
    mc: McVersion,
    portal_x: i32,
    portal_z: i32,
    cfg: &HuntConfig,
) -> Option<(Option<String>, Vec<String>)> {
    let mut notes = Vec::new();

    if let Some(max_d) = cfg.max_portal_dist {
        let d = (portal_x as f64).hypot(portal_z as f64);
        if d > max_d as f64 {
            return None;
        }
    }

    let mut spawn_biome_out = None;
    let mut cached_spawn: Option<(i32, i32)> = None;

    if let Some(ref biome_q) = cfg.required_spawn_biome {
        let q = biome_q.trim().to_ascii_lowercase();
        if !q.is_empty() {
            let (sx, sz, bid) = with_thread_generator(mc, seed, |g| {
                let (sx, sz) = g.get_spawn();
                let bid = g.get_biome_at(sx, 319, sz);
                (sx, sz, bid)
            });
            cached_spawn = Some((sx, sz));
            let raw = biome_raw_name(mc, bid).to_ascii_lowercase();
            let pretty = biome_name(mc, bid);
            if !raw.contains(&q) && !pretty.to_ascii_lowercase().contains(&q) {
                return None;
            }
            spawn_biome_out = Some(pretty.clone());
            notes.push(format!("Spawn: {pretty}"));
        }
    }

    if let Some(ref sf) = cfg.required_overworld_structure {
        let (cx, cz) = match cached_spawn {
            Some(p) => p,
            None => (0, 0),
        };
        let found = with_thread_generator_dim(mc, Dimension::Overworld, seed, |g| {
            g.has_structure_within_radius(sf.structure, cx, cz, sf.radius.clamp(64, 5000))
        });
        let (fx, fz) = found?;
        let d = (((fx - cx) as f64).hypot((fz - cz) as f64)).round() as i32;
        notes.push(format!("{} ({}m)", sf.structure.label(), d));
    }

    if let Some(ref nf) = cfg.required_nether_structure {
        let found = with_thread_generator_dim(mc, Dimension::Nether, seed, |g| {
            g.has_structure_within_radius(nf.structure, 0, 0, nf.radius.clamp(64, 2000))
        });
        let (fx, fz) = found?;
        let d = ((fx as f64).hypot(fz as f64)).round() as i32;
        notes.push(format!("{} ({}m)", nf.structure.label(), d));
    }

    Some((spawn_biome_out, notes))
}

#[allow(clippy::too_many_arguments)]
fn run_hunt_loop(
    job_id: u64,
    cfg: HuntConfig,
    mc: McVersion,
    using_gpu: bool,
    stop_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
    snapshot: Arc<Mutex<HuntSnapshot>>,
    tx: broadcast::Sender<HuntSnapshot>,
) {
    let start_seed: i64 = match cfg.start_seed.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => parse_seed(s).0,
        _ => fastrand::i64(..),
    };

    let min_eyes = cfg.min_eyes.clamp(4, 12);
    let max_strongholds = cfg.mode.max_strongholds();
    let max_hits = cfg.max_hits.unwrap_or(200).clamp(1, 1000);
    let max_seeds = cfg.max_seeds.filter(|&m| m > 0);
    let use_turbo_cpu = mc.supports_parallel_strongholds();

    let mut active_elapsed = Duration::ZERO;
    let mut seeds_scanned: u64 = 0;
    let mut portals_evaluated: u64 = 0;
    let mut cursor_offset: u64 = 0;
    let mut last_broadcast = Instant::now();
    let mut hits: Vec<HuntHit> = Vec::new();
    let mut total_hits: usize = 0;

    while !stop_flag.load(Ordering::Relaxed) {
        if pause_flag.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(50));
            continue;
        }

        if let Some(cap) = max_seeds {
            if seeds_scanned >= cap {
                break;
            }
        }

        let batch_t0 = Instant::now();
        let mut batch_hits: Vec<HuntHit> = Vec::new();

        if using_gpu {
            // GPU Path: collect 256 clean 48-bit Ring 1 layouts on CPU, then test all 65,536 upper-16-bit
            // world seeds per layout in ONE GPU dispatch (16,777,216 world seeds per batch)!
            let gpu_opt = global_gpu_engine();
            if let Some(gpu_mtx) = gpu_opt {
                let target_layouts: usize = match max_seeds {
                    Some(cap) => {
                        let rem = cap.saturating_sub(seeds_scanned);
                        ((rem + 65_535) / 65_536).clamp(1, 256) as usize
                    }
                    None => 256,
                };
                let struct_batch_start = (start_seed as u64 & 0x0000_FFFF_FFFF_FFFF)
                    .wrapping_add(cursor_offset);
                // Sample structure seeds in parallel to collect `target_layouts` clean single-chunk layouts
                let scan_span = (target_layouts * 4) as u64;
                cursor_offset = cursor_offset.wrapping_add(scan_span);

                #[derive(Clone)]
                struct CpuLayoutMeta {
                    struct_seed: u64,
                    cand: StrongholdCandidate,
                    fast_cx: i32,
                    fast_cz: i32,
                    portal_x: i32,
                    portal_y: i32,
                    portal_z: i32,
                    portal_cx: i32,
                    portal_cz: i32,
                }

                let mut metas: Vec<CpuLayoutMeta> = (0..scan_span)
                    .into_par_iter()
                    .map_init(StrongholdGenerator::new, |sh_gen, off| {
                        let s48 = struct_batch_start.wrapping_add(off) & 0x0000_FFFF_FFFF_FFFF;
                        let cands = collect_stronghold_candidates(mc, s48 as i64, 1);
                        let cand = cands.first().copied()?;
                        let (fast_cx, fast_cz) = fast_all_valid_stronghold_chunk(&cand);
                        sh_gen.generate(s48 as i64, fast_cx, fast_cz, mc, true);
                        let solved = sh_gen.solve_portal(s48 as i64, mc)?;
                        // GPU evaluates clean single-chunk portals for exact 65,536x bit-exact equivalence
                        if !solved.exact_guaranteed || solved.chunks_spanned != 1 {
                            return None;
                        }
                        if let Some(max_d) = cfg.max_portal_dist {
                            if (solved.portal_x as f64).hypot(solved.portal_z as f64) > max_d as f64 {
                                return None;
                            }
                        }
                        Some(CpuLayoutMeta {
                            struct_seed: s48,
                            cand,
                            fast_cx,
                            fast_cz,
                            portal_x: solved.portal_x,
                            portal_y: solved.portal_y,
                            portal_z: solved.portal_z,
                            portal_cx: solved.portal_chunk_x,
                            portal_cz: solved.portal_chunk_z,
                        })
                    })
                    .flatten()
                    .collect();

                metas.truncate(target_layouts);

                if !metas.is_empty() {
                    let gpu_inputs: Vec<GpuLayoutInput> = metas
                        .iter()
                        .map(|m| GpuLayoutInput {
                            struct_seed_lo: m.struct_seed as u32,
                            struct_seed_hi16: ((m.struct_seed >> 32) & 0xFFFF) as u32,
                            portal_bx: m.portal_cx << 4,
                            portal_bz: m.portal_cz << 4,
                        })
                        .collect();

                    let raw_gpu_hits = {
                        let engine = gpu_mtx.lock();
                        engine.evaluate_layouts(&gpu_inputs, min_eyes, mc.stronghold_feature_salt())
                    };

                    let seeds_in_dispatch = (metas.len() as u64) * 65_536;
                    seeds_scanned += seeds_in_dispatch;
                    portals_evaluated += seeds_in_dispatch;

                    // Verify every GPU hit with full Cubiomes biome snapping + extra filters in parallel!
                    let verified: Vec<HuntHit> = raw_gpu_hits
                        .par_iter()
                        .filter_map(|gh| {
                            let meta = metas.get(gh.layout_idx as usize)?;
                            let world_seed =
                                (((gh.hi16 as u64) << 48) | meta.struct_seed) as i64;
                            let exact_sh = with_thread_generator(mc, world_seed, |g| {
                                g.snap_stronghold(&meta.cand, false)
                            });
                            if (exact_sh.chunk_x, exact_sh.chunk_z) != (meta.fast_cx, meta.fast_cz)
                            {
                                return None;
                            }
                            let (spawn_biome, notes) = check_extra_filters(
                                world_seed,
                                mc,
                                meta.portal_x,
                                meta.portal_z,
                                &cfg,
                            )?;
                            let mut full_gen = StrongholdGenerator::new();
                            full_gen.generate(world_seed, exact_sh.chunk_x, exact_sh.chunk_z, mc, false);
                            let exact_y = full_gen
                                .solve_portal(world_seed, mc)
                                .map(|s| s.portal_y)
                                .unwrap_or(meta.portal_y);
                            let dist = ((meta.portal_x as f64).hypot(meta.portal_z as f64) * 10.0)
                                .round()
                                / 10.0;
                            Some(HuntHit {
                                seed: world_seed.to_string(),
                                max_eyes: gh.eye_count as u8,
                                pre_lit: gh.eye_mask == 0xFFF,
                                exact_guaranteed: true,
                                portal_x: meta.portal_x,
                                portal_y: exact_y,
                                portal_z: meta.portal_z,
                                ring: 1,
                                dist_origin: dist,
                                eye_mask: gh.eye_mask as u16,
                                spawn_biome,
                                matched_notes: notes,
                                via_gpu: true,
                            })
                        })
                        .collect();
                    batch_hits.extend(verified);
                }
            }
        } else {
            // CPU Turbo Rayon Path: smooth micro-batches so pause/stop/SSE stay super responsive
            let chunk_size: u64 = match cfg.mode {
                ScanMode::Ring1 => 16_384,
                ScanMode::Rings1To2 => 4_096,
                ScanMode::All128 => 512,
            };
            let to_scan = match max_seeds {
                Some(cap) => chunk_size.min(cap.saturating_sub(seeds_scanned)),
                None => chunk_size,
            };
            if to_scan == 0 {
                break;
            }
            let base = start_seed.wrapping_add(cursor_offset as i64);
            cursor_offset = cursor_offset.wrapping_add(to_scan);

            let found: Vec<HuntHit> = (0..to_scan)
                .into_par_iter()
                .map_init(StrongholdGenerator::new, |sh_gen, off| {
                    let seed = base.wrapping_add(off as i64);
                    let mut best: Option<HuntHit> = None;

                    if use_turbo_cpu {
                        let candidates =
                            collect_stronghold_candidates(mc, seed, max_strongholds);
                        for cand in &candidates {
                            if let Some(max_d) = cfg.max_portal_dist {
                                // Cheap approx distance cull before layout gen (+256 block margin)
                                let approx_d =
                                    (cand.approx_x as f64).hypot(cand.approx_z as f64);
                                if approx_d > (max_d + 256) as f64 {
                                    continue;
                                }
                            }
                            let (fast_cx, fast_cz) = fast_all_valid_stronghold_chunk(cand);
                            sh_gen.generate(seed, fast_cx, fast_cz, mc, true);
                            let Some(fast_solved) = sh_gen.solve_portal(seed, mc) else {
                                continue;
                            };
                            if fast_solved.eye_count < min_eyes {
                                continue;
                            }
                            if cfg.only_exact && !fast_solved.exact_guaranteed {
                                continue;
                            }

                            // Full Cubiomes biome verification
                            let exact_sh = with_thread_generator(mc, seed, |g| {
                                g.snap_stronghold(cand, false)
                            });
                            let verified = if (exact_sh.chunk_x, exact_sh.chunk_z)
                                == (fast_cx, fast_cz)
                            {
                                fast_solved
                            } else {
                                sh_gen.generate(
                                    seed,
                                    exact_sh.chunk_x,
                                    exact_sh.chunk_z,
                                    mc,
                                    true,
                                );
                                let Some(v) = sh_gen.solve_portal(seed, mc) else {
                                    continue;
                                };
                                if v.eye_count < min_eyes
                                    || (cfg.only_exact && !v.exact_guaranteed)
                                {
                                    continue;
                                }
                                v
                            };

                            let Some((spawn_biome, notes)) = check_extra_filters(
                                seed,
                                mc,
                                verified.portal_x,
                                verified.portal_z,
                                &cfg,
                            ) else {
                                continue;
                            };

                            let dist = ((verified.portal_x as f64)
                                .hypot(verified.portal_z as f64)
                                * 10.0)
                                .round()
                                / 10.0;
                            let replace = match &best {
                                None => true,
                                Some(prev) => {
                                    verified.eye_count > prev.max_eyes
                                        || (verified.eye_count == prev.max_eyes
                                            && dist < prev.dist_origin)
                                }
                            };
                            if replace {
                                best = Some(HuntHit {
                                    seed: seed.to_string(),
                                    max_eyes: verified.eye_count,
                                    pre_lit: verified.pre_lit,
                                    exact_guaranteed: verified.exact_guaranteed,
                                    portal_x: verified.portal_x,
                                    portal_y: verified.portal_y,
                                    portal_z: verified.portal_z,
                                    ring: cand.ring + 1,
                                    dist_origin: dist,
                                    eye_mask: verified.eye_mask,
                                    spawn_biome,
                                    matched_notes: notes,
                                    via_gpu: false,
                                });
                            }
                        }
                    } else {
                        let strongholds = with_thread_generator(mc, seed, |g| {
                            g.find_strongholds(max_strongholds)
                        });
                        for sh in &strongholds {
                            sh_gen.generate(seed, sh.chunk_x, sh.chunk_z, mc, true);
                            let Some(solved) = sh_gen.solve_portal(seed, mc) else {
                                continue;
                            };
                            if solved.eye_count < min_eyes
                                || (cfg.only_exact && !solved.exact_guaranteed)
                            {
                                continue;
                            }
                            let Some((spawn_biome, notes)) = check_extra_filters(
                                seed,
                                mc,
                                solved.portal_x,
                                solved.portal_z,
                                &cfg,
                            ) else {
                                continue;
                            };
                            let dist = ((solved.portal_x as f64)
                                .hypot(solved.portal_z as f64)
                                * 10.0)
                                .round()
                                / 10.0;
                            let replace = match &best {
                                None => true,
                                Some(prev) => {
                                    solved.eye_count > prev.max_eyes
                                        || (solved.eye_count == prev.max_eyes
                                            && dist < prev.dist_origin)
                                }
                            };
                            if replace {
                                best = Some(HuntHit {
                                    seed: seed.to_string(),
                                    max_eyes: solved.eye_count,
                                    pre_lit: solved.pre_lit,
                                    exact_guaranteed: solved.exact_guaranteed,
                                    portal_x: solved.portal_x,
                                    portal_y: solved.portal_y,
                                    portal_z: solved.portal_z,
                                    ring: sh.ring + 1,
                                    dist_origin: dist,
                                    eye_mask: solved.eye_mask,
                                    spawn_biome,
                                    matched_notes: notes,
                                    via_gpu: false,
                                });
                            }
                        }
                    }

                    best
                })
                .flatten()
                .collect();

            seeds_scanned += to_scan;
            portals_evaluated += to_scan * (max_strongholds as u64);
            batch_hits.extend(found);
        }

        active_elapsed += batch_t0.elapsed();
        let had_new_hits = !batch_hits.is_empty();
        if had_new_hits {
            total_hits += batch_hits.len();
            hits.extend(batch_hits);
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
            hits.truncate(max_hits);
        }

        if had_new_hits || last_broadcast.elapsed() >= Duration::from_millis(120) {
            last_broadcast = Instant::now();
            let secs = active_elapsed.as_secs_f64().max(1e-6);
            let snap = {
                let mut s = snapshot.lock();
                if s.job_id != job_id {
                    return;
                }
                s.seeds_scanned = seeds_scanned;
                s.portals_evaluated = portals_evaluated;
                s.elapsed_ms = (secs * 1000.0 * 10.0).round() / 10.0;
                s.seeds_per_sec = (seeds_scanned as f64 / secs).round();
                s.portals_per_sec = (portals_evaluated as f64 / secs).round();
                s.total_hits = total_hits;
                s.hits = hits.clone();
                s.clone()
            };
            let _ = tx.send(snap);
        }
    }

    // Finalize job status
    let secs = active_elapsed.as_secs_f64().max(1e-6);
    let final_snap = {
        let mut s = snapshot.lock();
        if s.job_id != job_id {
            return;
        }
        s.state = if stop_flag.load(Ordering::Relaxed) {
            HuntState::Stopped
        } else {
            HuntState::Completed
        };
        s.seeds_scanned = seeds_scanned;
        s.portals_evaluated = portals_evaluated;
        s.elapsed_ms = (secs * 1000.0 * 10.0).round() / 10.0;
        s.seeds_per_sec = (seeds_scanned as f64 / secs).round();
        s.portals_per_sec = (portals_evaluated as f64 / secs).round();
        s.total_hits = total_hits;
        s.hits = hits;
        s.clone()
    };
    let _ = tx.send(final_snap);
}
