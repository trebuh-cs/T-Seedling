pub mod api;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::Router;
use rust_embed::Embed;
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;

use crate::mc::gpu_hunter::gpu_info;
use crate::server::api::AppState;

#[derive(Embed)]
#[folder = "frontend/dist"]
struct FrontendAssets;

pub async fn run_server(
    host: &str,
    port: u16,
    open_browser: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let state = Arc::new(AppState::new());

    let app = Router::new()
        .route("/api/health", get(api::health))
        .route("/api/gpu/info", get(api::gpu_status))
        .route("/api/presets", get(api::presets))
        .route("/api/analyze", get(api::analyze))
        .route("/api/tile", get(api::tile))
        .route("/api/biome", get(api::biome_at))
        .route("/api/structures", get(api::structures_in_region))
        .route("/api/slime", get(api::slime_chunks))
        .route("/api/stronghold", get(api::stronghold_blueprint))
        .route("/api/scan", post(api::batch_scan))
        // Streaming Multi-Million Seed Hunter (CPU & GPU)
        .route("/api/hunt/start", post(api::hunt_start))
        .route("/api/hunt/pause", post(api::hunt_pause))
        .route("/api/hunt/resume", post(api::hunt_resume))
        .route("/api/hunt/stop", post(api::hunt_stop))
        .route("/api/hunt/status", get(api::hunt_status))
        .route("/api/hunt/stream", get(api::hunt_stream))
        // Saved Seed Vault & Export
        .route("/api/vault", get(api::vault_list).post(api::vault_save))
        .route("/api/vault/export", get(api::vault_export))
        .route("/api/vault/{id}", patch(api::vault_update).delete(api::vault_delete))
        .fallback(serve_embedded_frontend)
        .layer(CompressionLayer::new())
        .layer(CorsLayer::permissive())
        .with_state(state);

    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    let url = format!(
        "http://{}:{}",
        if host == "0.0.0.0" { "127.0.0.1" } else { host },
        port
    );

    let g = gpu_info();
    println!();
    println!(
        "  T-Seedling v{} — Minecraft Multi-Dimension Biome, Structure & End Portal Suite",
        env!("CARGO_PKG_VERSION")
    );
    println!(
        "  Engine : Cubiomes (C) + Rust ({} CPU threads)",
        rayon::current_num_threads()
    );
    println!("  GPU    : {} [{}]", g.name, g.backend);
    println!("  Server : {url}");
    println!("  Press Ctrl+C to stop.");
    println!();

    if open_browser {
        let _ = open::that(&url);
    }

    axum::serve(listener, app).await?;
    Ok(())
}

async fn serve_embedded_frontend(uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    let path = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    if let Some(file) = FrontendAssets::get(path) {
        let mime = mime_guess::from_path(path).first_or_octet_stream();
        return (
            [(header::CONTENT_TYPE, mime.as_ref().to_string())],
            file.data.into_owned(),
        )
            .into_response();
    }

    if let Some(index) = FrontendAssets::get("index.html") {
        return (
            [(header::CONTENT_TYPE, "text/html; charset=utf-8".to_string())],
            index.data.into_owned(),
        )
            .into_response();
    }

    (StatusCode::NOT_FOUND, "Frontend assets not built yet").into_response()
}
