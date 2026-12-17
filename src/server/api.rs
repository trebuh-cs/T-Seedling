use std::convert::Infallible;
use std::io::Cursor;
use std::num::NonZeroUsize;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_util::stream::{self, Stream};
use lru::LruCache;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;

use crate::mc::cubiomes::{
    biome_color, biome_name, fixed_end_gateways, is_slime_chunk, with_thread_generator_dim,
};
use crate::mc::gpu_hunter::{gpu_info, GpuInfo};
use crate::mc::hunter::{HuntConfig, HuntSnapshot, HunterManager};
use crate::mc::scanner::{
    analyze_seed_input, run_batch_scan, BatchScanRequest, BatchScanResult, SeedAnalysis,
};
use crate::mc::stronghold::{StrongholdBlueprint, StrongholdGenerator};
use crate::mc::{parse_seed, Dimension, McVersion, StructureKind};
use crate::vault::{SeedVault, VaultEntry, VaultPatch};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TileCacheKey {
    pub seed: i64,
    pub mc: McVersion,
    pub dim: Dimension,
    pub scale: i32,
    pub tx: i32,
    pub tz: i32,
    pub size: u32,
    pub borders: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct AnalysisCacheKey {
    pub seed: i64,
    pub mc: McVersion,
}

pub struct AppState {
    pub tile_cache: Mutex<LruCache<TileCacheKey, Arc<Vec<u8>>>>,
    pub analysis_cache: Mutex<LruCache<AnalysisCacheKey, Arc<SeedAnalysis>>>,
    pub vault: SeedVault,
    pub hunter: HunterManager,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            tile_cache: Mutex::new(LruCache::new(NonZeroUsize::new(2048).unwrap())),
            analysis_cache: Mutex::new(LruCache::new(NonZeroUsize::new(128).unwrap())),
            vault: SeedVault::load_default(),
            hunter: HunterManager::new(),
        }
    }
}

#[derive(Serialize)]
pub struct HealthResponse {
    pub ok: bool,
    pub name: &'static str,
    pub version: &'static str,
    pub threads: usize,
    pub gpu: GpuInfo,
}

pub async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        name: "T-Seedling",
        version: env!("CARGO_PKG_VERSION"),
        threads: rayon::current_num_threads(),
        gpu: gpu_info(),
    })
}

pub async fn gpu_status() -> Json<GpuInfo> {
    Json(gpu_info())
}

#[derive(Serialize)]
pub struct PresetSeed {
    pub label: &'static str,
    pub seed: &'static str,
    pub mc: &'static str,
    pub badge: &'static str,
    pub description: &'static str,
}

pub async fn presets() -> Json<Vec<PresetSeed>> {
    Json(vec![
        PresetSeed {
            label: "12-Eye God Seed #1",
            seed: "2040984539113960933",
            mc: "1.21.4",
            badge: "12 EYES",
            description: "Verified natural 12-eye pre-lit End Portal in Ring 1 (X: 1371, Z: 1419)",
        },
        PresetSeed {
            label: "12-Eye God Seed #2",
            seed: "2598577000427963780",
            mc: "1.21.4",
            badge: "12 EYES",
            description: "Verified natural 12-eye pre-lit End Portal in Ring 1 (X: 633, Z: 1367)",
        },
        PresetSeed {
            label: "7-Eye Split-Chunk Seed",
            seed: "-6979438443791833367",
            mc: "1.21.4",
            badge: "7 EYES",
            description: "Verified 7-eye portal straddling chunk border in Ring 7 (-13968, 1, -14165)",
        },
        PresetSeed {
            label: "T-Seedling",
            seed: "T-Seedling",
            mc: "1.21.4",
            badge: "TEXT SEED",
            description: "Text seed hashed with Java String.hashCode()",
        },
        PresetSeed {
            label: "Seed Zero",
            seed: "0",
            mc: "1.21.4",
            badge: "CLASSIC",
            description: "Origin seed 0 across Overworld, Nether, and The End",
        },
    ])
}

#[derive(Deserialize)]
pub struct AnalyzeQuery {
    pub seed: String,
    #[serde(default)]
    pub mc: Option<String>,
}

pub async fn analyze(
    State(state): State<Arc<AppState>>,
    Query(q): Query<AnalyzeQuery>,
) -> Result<Json<SeedAnalysis>, (StatusCode, String)> {
    let mc = q
        .mc
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();
    let (parsed_seed, _) = parse_seed(&q.seed);
    let key = AnalysisCacheKey {
        seed: parsed_seed,
        mc,
    };

    if let Some(cached) = state.analysis_cache.lock().get(&key).cloned() {
        let mut out = (*cached).clone();
        out.seed_input = q.seed;
        return Ok(Json(out));
    }

    let seed_input = q.seed.clone();
    let result = tokio::task::spawn_blocking(move || analyze_seed_input(&seed_input, mc))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    state
        .analysis_cache
        .lock()
        .put(key, Arc::new(result.clone()));

    Ok(Json(result))
}

#[derive(Deserialize)]
pub struct TileQuery {
    pub seed: String,
    #[serde(default)]
    pub mc: Option<String>,
    #[serde(default)]
    pub dim: Option<String>,
    pub scale: i32,
    pub tx: i32,
    pub tz: i32,
    #[serde(default = "default_tile_size")]
    pub size: u32,
    #[serde(default = "default_borders")]
    pub borders: u8,
}

fn default_tile_size() -> u32 {
    256
}
fn default_borders() -> u8 {
    1
}

pub async fn tile(
    State(state): State<Arc<AppState>>,
    Query(q): Query<TileQuery>,
) -> Result<Response, (StatusCode, String)> {
    let scale = match q.scale {
        1 | 4 | 16 | 64 | 256 => q.scale,
        _ => {
            return Err((
                StatusCode::BAD_REQUEST,
                "scale must be 1, 4, 16, 64, or 256".into(),
            ))
        }
    };
    let size = q.size.clamp(64, 512);
    let mc = q
        .mc
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();
    let dim = q
        .dim
        .as_deref()
        .map(Dimension::from_str_loose)
        .unwrap_or_default();
    let (seed, _) = parse_seed(&q.seed);
    let borders = q.borders != 0;

    let key = TileCacheKey {
        seed,
        mc,
        dim,
        scale,
        tx: q.tx,
        tz: q.tz,
        size,
        borders,
    };

    if let Some(png_bytes) = state.tile_cache.lock().get(&key).cloned() {
        return Ok(png_response((*png_bytes).clone()));
    }

    let tx = q.tx;
    let tz = q.tz;
    let png_bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let origin_x = tx.saturating_mul(size as i32);
        let origin_z = tz.saturating_mul(size as i32);
        let y_scaled = match (dim, scale) {
            (Dimension::Overworld, 1) => 319,
            (Dimension::Overworld, _) => 79,
            _ => 0,
        };

        let rgba = with_thread_generator_dim(mc, dim, seed, |g| {
            g.render_biome_tile(
                scale,
                origin_x,
                origin_z,
                size as usize,
                size as usize,
                y_scaled,
                borders,
            )
        })
        .map_err(|e| format!("cubiomes tile error: {e}"))?;

        encode_png_fast(&rgba, size, size)
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let arc = Arc::new(png_bytes);
    state.tile_cache.lock().put(key, arc.clone());
    Ok(png_response((*arc).clone()))
}

fn png_response(bytes: Vec<u8>) -> Response {
    (
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "public, max-age=3600, immutable"),
        ],
        bytes,
    )
        .into_response()
}

fn encode_png_fast(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((width * height / 2) as usize);
    {
        let mut encoder = png::Encoder::new(Cursor::new(&mut out), width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        encoder.set_filter(png::FilterType::Sub);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

#[derive(Deserialize)]
pub struct BiomeQuery {
    pub seed: String,
    #[serde(default)]
    pub mc: Option<String>,
    #[serde(default)]
    pub dim: Option<String>,
    pub x: i32,
    pub z: i32,
}

#[derive(Serialize)]
pub struct BiomePointResponse {
    pub x: i32,
    pub z: i32,
    pub dim: String,
    pub chunk_x: i32,
    pub chunk_z: i32,
    pub nether_x: i32,
    pub nether_z: i32,
    pub overworld_x: i32,
    pub overworld_z: i32,
    pub biome_id: i32,
    pub biome_name: String,
    pub biome_color: String,
}

pub async fn biome_at(
    Query(q): Query<BiomeQuery>,
) -> Result<Json<BiomePointResponse>, (StatusCode, String)> {
    let mc = q
        .mc
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();
    let dim = q
        .dim
        .as_deref()
        .map(Dimension::from_str_loose)
        .unwrap_or_default();
    let (seed, _) = parse_seed(&q.seed);
    let x = q.x;
    let z = q.z;

    let biome_id = tokio::task::spawn_blocking(move || {
        with_thread_generator_dim(mc, dim, seed, |g| {
            g.get_biome_at(x, if dim == Dimension::Overworld { 319 } else { 0 }, z)
        })
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let rgb = biome_color(biome_id);
    let (nether_x, nether_z, overworld_x, overworld_z) = match dim {
        Dimension::Nether => (x, z, x.saturating_mul(8), z.saturating_mul(8)),
        _ => (x.div_euclid(8), z.div_euclid(8), x, z),
    };

    Ok(Json(BiomePointResponse {
        x,
        z,
        dim: dim.as_str().to_string(),
        chunk_x: x >> 4,
        chunk_z: z >> 4,
        nether_x,
        nether_z,
        overworld_x,
        overworld_z,
        biome_id,
        biome_name: biome_name(mc, biome_id),
        biome_color: format!("#{:02x}{:02x}{:02x}", rgb[0], rgb[1], rgb[2]),
    }))
}

#[derive(Deserialize)]
pub struct StructuresQuery {
    pub seed: String,
    #[serde(default)]
    pub mc: Option<String>,
    #[serde(default)]
    pub dim: Option<String>,
    pub min_x: i32,
    pub min_z: i32,
    pub max_x: i32,
    pub max_z: i32,
    pub types: String,
}

#[derive(Serialize)]
pub struct StructureItem {
    pub kind: &'static str,
    pub label: &'static str,
    pub x: i32,
    pub z: i32,
    pub has_ship: bool,
    pub fixed_gateway: bool,
}

#[derive(Serialize)]
pub struct StructuresResponse {
    pub dim: String,
    pub structures: Vec<StructureItem>,
}

pub async fn structures_in_region(
    Query(q): Query<StructuresQuery>,
) -> Result<Json<StructuresResponse>, (StatusCode, String)> {
    let mc = q
        .mc
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();
    let dim = q
        .dim
        .as_deref()
        .map(Dimension::from_str_loose)
        .unwrap_or_default();
    let (seed, _) = parse_seed(&q.seed);

    let kinds: Vec<StructureKind> = q
        .types
        .split(',')
        .filter_map(StructureKind::from_str_loose)
        .filter(|k| k.dimension() == dim)
        .collect();

    if kinds.is_empty() {
        return Ok(Json(StructuresResponse {
            dim: dim.as_str().to_string(),
            structures: Vec::new(),
        }));
    }

    let min_x = q.min_x.min(q.max_x);
    let max_x = q.min_x.max(q.max_x);
    let min_z = q.min_z.min(q.max_z);
    let max_z = q.min_z.max(q.max_z);

    let items = tokio::task::spawn_blocking(move || {
        let mut out = Vec::new();
        with_thread_generator_dim(mc, dim, seed, |g| {
            for kind in kinds {
                if kind == StructureKind::EndGateway {
                    // Add fixed 20 inner gateways if within bounds
                    for gw in fixed_end_gateways(mc, seed) {
                        if gw.x >= min_x && gw.x <= max_x && gw.z >= min_z && gw.z <= max_z {
                            out.push(StructureItem {
                                kind: kind.as_str(),
                                label: "End Gateway (Inner)",
                                x: gw.x,
                                z: gw.z,
                                has_ship: false,
                                fixed_gateway: true,
                            });
                        }
                    }
                }

                let found = g.find_structures_in_box(kind, min_x, min_z, max_x, max_z, 300);
                for s in found {
                    out.push(StructureItem {
                        kind: kind.as_str(),
                        label: if kind == StructureKind::EndCity && (s.flags & 1) != 0 {
                            "End City (Elytra Ship)"
                        } else {
                            kind.label()
                        },
                        x: s.x,
                        z: s.z,
                        has_ship: (s.flags & 1) != 0,
                        fixed_gateway: (s.flags & 2) != 0,
                    });
                }
            }
        });
        out
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok(Json(StructuresResponse {
        dim: dim.as_str().to_string(),
        structures: items,
    }))
}

#[derive(Deserialize)]
pub struct SlimeQuery {
    pub seed: String,
    pub cx0: i32,
    pub cz0: i32,
    pub cx1: i32,
    pub cz1: i32,
}

#[derive(Serialize)]
pub struct SlimeResponse {
    pub chunks: Vec<[i32; 2]>,
}

pub async fn slime_chunks(
    Query(q): Query<SlimeQuery>,
) -> Result<Json<SlimeResponse>, (StatusCode, String)> {
    let (seed, _) = parse_seed(&q.seed);
    let cx0 = q.cx0.min(q.cx1);
    let cx1 = q.cx0.max(q.cx1);
    let cz0 = q.cz0.min(q.cz1);
    let cz1 = q.cz0.max(q.cz1);

    let area = (cx1 as i64 - cx0 as i64 + 1) * (cz1 as i64 - cz0 as i64 + 1);
    if area > 12_000 {
        return Ok(Json(SlimeResponse { chunks: Vec::new() }));
    }

    let mut chunks = Vec::new();
    for cz in cz0..=cz1 {
        for cx in cx0..=cx1 {
            if is_slime_chunk(seed, cx, cz) {
                chunks.push([cx, cz]);
            }
        }
    }

    Ok(Json(SlimeResponse { chunks }))
}

#[derive(Deserialize)]
pub struct BlueprintQuery {
    pub seed: String,
    #[serde(default)]
    pub mc: Option<String>,
    pub chunk_x: i32,
    pub chunk_z: i32,
}

pub async fn stronghold_blueprint(
    Query(q): Query<BlueprintQuery>,
) -> Result<Json<StrongholdBlueprint>, (StatusCode, String)> {
    let mc = q
        .mc
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();
    let (seed, _) = parse_seed(&q.seed);
    let cx = q.chunk_x;
    let cz = q.chunk_z;

    let bp = tokio::task::spawn_blocking(move || {
        let mut sh_gen = StrongholdGenerator::new();
        sh_gen.generate(seed, cx, cz, mc, false);
        sh_gen.build_blueprint(seed, cx, cz, mc)
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
    .ok_or_else(|| (StatusCode::NOT_FOUND, "Stronghold portal room not found".into()))?;

    Ok(Json(bp))
}

pub async fn batch_scan(
    Json(req): Json<BatchScanRequest>,
) -> Result<Json<BatchScanResult>, (StatusCode, String)> {
    let result = tokio::task::spawn_blocking(move || run_batch_scan(&req))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(result))
}

// --- Streaming Seed Hunter Endpoints ---

pub async fn hunt_start(
    State(state): State<Arc<AppState>>,
    Json(cfg): Json<HuntConfig>,
) -> Json<HuntSnapshot> {
    Json(state.hunter.start(cfg))
}

pub async fn hunt_pause(State(state): State<Arc<AppState>>) -> Json<HuntSnapshot> {
    Json(state.hunter.pause())
}

pub async fn hunt_resume(State(state): State<Arc<AppState>>) -> Json<HuntSnapshot> {
    Json(state.hunter.resume())
}

pub async fn hunt_stop(State(state): State<Arc<AppState>>) -> Json<HuntSnapshot> {
    Json(state.hunter.stop())
}

pub async fn hunt_status(State(state): State<Arc<AppState>>) -> Json<HuntSnapshot> {
    Json(state.hunter.snapshot())
}

pub async fn hunt_stream(
    State(state): State<Arc<AppState>>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let initial = state.hunter.snapshot();
    let rx = state.hunter.subscribe();

    let init_stream = stream::once(async move {
        let data = serde_json::to_string(&initial).unwrap_or_default();
        Ok::<Event, Infallible>(Event::default().data(data))
    });

    let live_stream = BroadcastStream::new(rx).filter_map(|item| match item {
        Ok(snap) => {
            let data = serde_json::to_string(&snap).unwrap_or_default();
            Some(Ok::<Event, Infallible>(Event::default().data(data)))
        }
        Err(_) => None,
    });

    Sse::new(init_stream.chain(live_stream))
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(10)))
}

// --- Saved Seed Vault Endpoints ---

pub async fn vault_list(State(state): State<Arc<AppState>>) -> Json<Vec<VaultEntry>> {
    Json(state.vault.list())
}

pub async fn vault_save(
    State(state): State<Arc<AppState>>,
    Json(entry): Json<VaultEntry>,
) -> Json<VaultEntry> {
    Json(state.vault.upsert(entry))
}

pub async fn vault_update(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(patch): Json<VaultPatch>,
) -> Result<Json<VaultEntry>, StatusCode> {
    state
        .vault
        .update(&id, patch)
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

pub async fn vault_delete(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> StatusCode {
    if state.vault.delete(&id) {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_FOUND
    }
}

#[derive(Deserialize)]
pub struct ExportQuery {
    #[serde(default = "default_export_fmt")]
    pub format: String,
}

fn default_export_fmt() -> String {
    "csv".to_string()
}

pub async fn vault_export(
    State(state): State<Arc<AppState>>,
    Query(q): Query<ExportQuery>,
) -> Response {
    if q.format.eq_ignore_ascii_case("jsonl") {
        (
            [
                (header::CONTENT_TYPE, "application/x-ndjson; charset=utf-8"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"t-seedling-vault.jsonl\"",
                ),
            ],
            state.vault.export_jsonl(),
        )
            .into_response()
    } else {
        (
            [
                (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"t-seedling-vault.csv\"",
                ),
            ],
            state.vault.export_csv(),
        )
            .into_response()
    }
}
