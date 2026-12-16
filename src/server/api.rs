use std::io::Cursor;
use std::num::NonZeroUsize;
use std::sync::Arc;

use axum::extract::{Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use lru::LruCache;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::mc::cubiomes::{biome_color, biome_name, with_thread_generator};
use crate::mc::scanner::{
    analyze_seed_input, run_batch_scan, BatchScanRequest, BatchScanResult, SeedAnalysis,
};
use crate::mc::{parse_seed, McVersion};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TileCacheKey {
    pub seed: i64,
    pub mc: McVersion,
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
}

impl AppState {
    pub fn new() -> Self {
        Self {
            tile_cache: Mutex::new(LruCache::new(NonZeroUsize::new(2048).unwrap())),
            analysis_cache: Mutex::new(LruCache::new(NonZeroUsize::new(128).unwrap())),
        }
    }
}

#[derive(Serialize)]
pub struct HealthResponse {
    pub ok: bool,
    pub name: &'static str,
    pub version: &'static str,
    pub threads: usize,
}

pub async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        name: "T-Seedling",
        version: env!("CARGO_PKG_VERSION"),
        threads: rayon::current_num_threads(),
    })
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
            description: "Origin seed 0 across all 8 stronghold rings",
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
        _ => return Err((StatusCode::BAD_REQUEST, "scale must be 1, 4, 16, 64, or 256".into())),
    };
    let size = q.size.clamp(64, 512);
    let mc = q
        .mc
        .as_deref()
        .map(McVersion::from_str_loose)
        .unwrap_or_default();
    let (seed, _) = parse_seed(&q.seed);
    let borders = q.borders != 0;

    let key = TileCacheKey {
        seed,
        mc,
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
        let y_scaled = match scale {
            1 => 319,
            _ => 79,
        };

        let rgba = with_thread_generator(mc, seed, |g| {
            g.render_biome_tile(scale, origin_x, origin_z, size as usize, size as usize, y_scaled, borders)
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
    pub x: i32,
    pub z: i32,
}

#[derive(Serialize)]
pub struct BiomePointResponse {
    pub x: i32,
    pub z: i32,
    pub chunk_x: i32,
    pub chunk_z: i32,
    pub nether_x: i32,
    pub nether_z: i32,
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
    let (seed, _) = parse_seed(&q.seed);
    let x = q.x;
    let z = q.z;

    let biome_id = tokio::task::spawn_blocking(move || {
        with_thread_generator(mc, seed, |g| g.get_biome_at(x, 319, z))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let rgb = biome_color(biome_id);
    Ok(Json(BiomePointResponse {
        x,
        z,
        chunk_x: x >> 4,
        chunk_z: z >> 4,
        nether_x: x.div_euclid(8),
        nether_z: z.div_euclid(8),
        biome_id,
        biome_name: biome_name(mc, biome_id),
        biome_color: format!("#{:02x}{:02x}{:02x}", rgb[0], rgb[1], rgb[2]),
    }))
}

pub async fn batch_scan(
    Json(req): Json<BatchScanRequest>,
) -> Result<Json<BatchScanResult>, (StatusCode, String)> {
    let result = tokio::task::spawn_blocking(move || run_batch_scan(&req))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(result))
}
