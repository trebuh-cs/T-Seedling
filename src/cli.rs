use std::time::Duration;

use clap::{Parser, Subcommand, ValueEnum};

use crate::mc::hunter::{HuntConfig, HuntState, HunterManager};
use crate::mc::scanner::{analyze_seed_input, run_batch_scan, BatchScanRequest, ScanMode};
use crate::mc::McVersion;

#[derive(Parser, Debug)]
#[command(
    name = "t-seedling",
    version,
    about = "Ultra-fast Minecraft biome map, structure viewer, stronghold blueprint, and GPU End Portal Eye analyzer"
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Option<Commands>,
}

#[derive(Subcommand, Debug)]
pub enum Commands {
    /// Start the local web UI server (default if no subcommand is provided)
    Serve {
        /// Host address to bind
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        /// Port to listen on
        #[arg(short, long, default_value_t = 3847)]
        port: u16,
        /// Do not automatically open the browser
        #[arg(long)]
        no_open: bool,
    },

    /// Analyze a single seed and print its top End Portals sorted by Eyes of Ender
    Inspect {
        /// Minecraft seed (numeric 64-bit integer or text string)
        seed: String,
        /// Minecraft version (e.g. 1.21.4, 1.20.6, 1.19.4, 1.18.2, 1.16.1)
        #[arg(long, default_value = "1.21.4")]
        mc: String,
        /// Maximum number of portals to print
        #[arg(short, long, default_value_t = 15)]
        top: usize,
        /// Emit full JSON output
        #[arg(long)]
        json: bool,
    },

    /// High-speed multi-threaded CPU batch scanner across thousands of seeds
    Scan {
        /// Starting seed (random if omitted)
        #[arg(long)]
        start: Option<String>,
        /// Number of sequential seeds to scan
        #[arg(short, long, default_value_t = 5000)]
        count: usize,
        /// Minimum Eyes of Ender required for a match
        #[arg(long, default_value_t = 5)]
        min_eyes: u8,
        /// Stronghold ring scope
        #[arg(long, value_enum, default_value_t = CliScanMode::Ring1)]
        mode: CliScanMode,
        /// Minecraft version
        #[arg(long, default_value = "1.21.4")]
        mc: String,
        /// Require clean chunk (100% cave-independent exact guarantee)
        #[arg(long)]
        only_exact: bool,
        /// Output JSON
        #[arg(long)]
        json: bool,
    },

    /// GPU-accelerated (wgpu DX12/Vulkan) hunter for rare 8–12 eye portals
    GpuHunt {
        /// Total world seeds to evaluate on GPU (default 50,000,000)
        #[arg(short, long, default_value_t = 50_000_000)]
        seeds: u64,
        /// Minimum Eyes of Ender required (default 8)
        #[arg(long, default_value_t = 8)]
        min_eyes: u8,
        /// Minecraft version
        #[arg(long, default_value = "1.21.4")]
        mc: String,
    },
}

#[derive(ValueEnum, Debug, Clone, Copy)]
pub enum CliScanMode {
    Ring1,
    Rings1To2,
    All128,
}

impl From<CliScanMode> for ScanMode {
    fn from(m: CliScanMode) -> Self {
        match m {
            CliScanMode::Ring1 => ScanMode::Ring1,
            CliScanMode::Rings1To2 => ScanMode::Rings1To2,
            CliScanMode::All128 => ScanMode::All128,
        }
    }
}

pub fn run_inspect(seed: &str, mc_str: &str, top: usize, json: bool) {
    let mc = McVersion::from_str_loose(mc_str);
    let res = analyze_seed_input(seed, mc);
    if json {
        println!("{}", serde_json::to_string_pretty(&res).unwrap());
        return;
    }

    println!(
        "Seed: {} (MC {}) | Spawn: ({}, {}) [{}] | Analyzed 128 strongholds in {:.2} ms",
        res.seed, res.mc_version, res.spawn_x, res.spawn_z, res.spawn_biome, res.elapsed_ms
    );
    println!(
        "Max Eyes: {}/12 | Avg: {:.2} | Pre-lit: {} | Guaranteed Exact: {}/{}",
        res.summary.max_eyes,
        res.summary.avg_eyes,
        res.summary.pre_lit_count,
        res.summary.exact_count,
        res.summary.total_portals
    );
    println!();
    println!(
        "{:<4} {:<6} {:<5} {:<20} {:<14} {:<10} {:<7} {}",
        "Rank", "Eyes", "Ring", "Portal (X, Y, Z)", "Nether (X,Z)", "Dist", "Exact", "Biome"
    );
    println!("{}", "-".repeat(86));
    for (i, p) in res.portals.iter().take(top).enumerate() {
        let lit = if p.pre_lit { "*" } else { " " };
        let exact = if p.exact_guaranteed { "YES" } else { "ovlp" };
        println!(
            "#{:<3} {:>2}/12{} R{:<4} ({:>6}, {:>3}, {:>6}) ({:>5}, {:>5}) {:>8.0}m  {:<7} {}",
            i + 1,
            p.eye_count,
            lit,
            p.ring,
            p.portal_x,
            p.portal_y,
            p.portal_z,
            p.nether_x,
            p.nether_z,
            p.dist_origin,
            exact,
            p.biome_name
        );
    }
}

pub fn run_scan_cli(
    start: Option<String>,
    count: usize,
    min_eyes: u8,
    mode: CliScanMode,
    mc_str: &str,
    only_exact: bool,
    json: bool,
) {
    let req = BatchScanRequest {
        start_seed: start,
        count,
        min_eyes,
        mode: mode.into(),
        mc_version: Some(mc_str.to_string()),
        max_results: Some(50),
        only_exact,
    };
    let res = run_batch_scan(&req);
    if json {
        println!("{}", serde_json::to_string_pretty(&res).unwrap());
        return;
    }

    println!(
        "Scanned {} seeds ({} portals) in {:.2} ms — {:.0} seeds/s ({:.0} portals/s) | Matches (>= {} eyes): {}",
        res.seeds_scanned,
        res.portals_evaluated,
        res.elapsed_ms,
        res.seeds_per_sec,
        res.portals_per_sec,
        min_eyes,
        res.total_matches
    );
    for (i, h) in res.hits.iter().take(25).enumerate() {
        println!(
            "  #{:<2} seed={:<20} eyes={:>2}/12 {} ring=R{} portal=({}, {}) dist={:.0}m",
            i + 1,
            h.seed,
            h.max_eyes,
            if h.exact_guaranteed { "[EXACT]" } else { "[OVLP] " },
            h.ring,
            h.portal_x,
            h.portal_z,
            h.dist_origin
        );
    }
}

pub fn run_gpu_hunt_cli(seeds: u64, min_eyes: u8, mc_str: &str) {
    let manager = HunterManager::new();
    let cfg = HuntConfig {
        start_seed: None,
        min_eyes,
        mode: ScanMode::Ring1,
        mc_version: Some(mc_str.to_string()),
        only_exact: true,
        max_portal_dist: None,
        required_overworld_structure: None,
        required_nether_structure: None,
        required_spawn_biome: None,
        use_gpu: true,
        max_seeds: Some(seeds),
        max_hits: Some(50),
    };
    let init = manager.start(cfg);
    println!(
        "GPU Hunt starting on {} [{}] | target={} seeds | min_eyes={}/12",
        init.gpu_info.name, init.gpu_info.backend, seeds, min_eyes
    );

    loop {
        std::thread::sleep(Duration::from_millis(120));
        let snap = manager.snapshot();
        if snap.state != HuntState::Running {
            println!(
                "Done! Evaluated {} world seeds in {:.1} ms — {:.2} M seeds/sec | Verified hits: {}",
                snap.seeds_scanned,
                snap.elapsed_ms,
                snap.seeds_per_sec / 1_000_000.0,
                snap.total_hits
            );
            for (i, h) in snap.hits.iter().take(20).enumerate() {
                println!(
                    "  #{:<2} seed={:<22} eyes={:>2}/12 [EXACT] R{} portal=({}, {}, {}) dist={:.0}m",
                    i + 1,
                    h.seed,
                    h.max_eyes,
                    h.ring,
                    h.portal_x,
                    h.portal_y,
                    h.portal_z,
                    h.dist_origin
                );
            }
            break;
        }
    }
}
