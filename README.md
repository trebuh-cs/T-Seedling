# T-Seedling

**Ultra-fast Minecraft Java Edition multi-dimension biome map, structure explorer, stronghold blueprint viewer, and GPU-accelerated End Portal Eye-of-Ender hunter** — powered by native C ([Cubiomes](https://github.com/Cubitect/cubiomes)), multi-threaded Rust, `wgpu` Vulkan/DX12 compute shaders, and React embedded into a single binary.

## Key Features

- **Multi-Dimension Interactive Biome & Structure Map (Overworld · Nether · The End)**
  - Native Cubiomes C tile renderer supporting zoom scales `1:1` through `1:256` with seamless biome contours and in-memory LRU caching.
  - **Synced 8:1 Overworld ↔ Nether Camera**: switching between Overworld and Nether automatically converts map coordinates and zoom by `8×`, with optional **Linked End Portals (÷8)** overlaid onto the Nether map to plan Nether highways past Fortresses & Bastions.
  - **20 Structure Overlays + Slime Chunks**: Villages, Ruined Portals, Desert Pyramids, Jungle Temples, Swamp Huts, Igloos, Pillager Outposts, Woodland Mansions, Ocean Monuments, Ancient Cities, Trail Ruins, Trial Chambers, Shipwrecks, Ocean Ruins, Buried Treasures, Slime Chunks, Nether Fortresses, Bastion Remnants, End Cities (highlighting **Elytra Ships**), and End Gateways.
- **Exact 128 End Portal & Eye-of-Ender Solver**
  - Parallelizes all 128 biome-snapped Strongholds across CPU cores.
  - Simulates vanilla `StrongholdPieces` layouts, exact `moveBelowSeaLevel` Y coordinates, and exact per-chunk `Xoroshiro128++` (`decoration_seed + 40019`, O(1) 760-step GF(2) jump) / `LegacyRandom` eye rolls across all 12 End Portal Frame blocks (including split-chunk portals and overlapping prior rooms).
  - Verified block-exact against real-world seeds:
    - `2040984539113960933` → `(1371, -2, 1419)` — **12/12 Pre-Lit**
    - `2598577000427963780` → `(633, -21, 1367)` — **12/12 Pre-Lit**
    - `-6979438443791833367` → `(-13968, 1, -14165)` — **7/12** (split-chunk + overlapping `ChestCorridor`)
- **Interactive Stronghold Blueprint Viewer (2D Top-Down & 3D Isometric Orbit)**
  - Inspect any stronghold's complete room-by-room floorplan, starter staircase, libraries, chest coordinates, Y-level slice filter, and highlighted **shortest corridor path** straight from Starter Staircase to End Portal Room.
- **Streaming Multi-Million Seed Hunter + GPU Turbo (`wgpu` Vulkan / DX12)**
  - Live SSE streaming hunter with Pause, Resume, Stop, and composable filters (Min Eyes, Ring Scope, Max Portal Distance, Required Spawn Biome, Required Overworld Structure within radius, Required Nether Structure within radius).
  - **GPU Compute Mode** (`portal_eyes.wgsl`): evaluates all 65,536 upper-16-bit world seeds per clean 48-bit layout in parallel on the GPU using a 64 KB L1-cached 760-step jump table, then verifies every hit with full Cubiomes biome snapping.
- **Saved Seed Vault, Side-by-Side Compare & CSV/JSONL Export**
  - Save seeds locally (`t-seedling-vault.json`) with custom labels, tags, and notes; compare up to 4 seeds side-by-side; export Vault, Hunter hits, or all 128 End Portals as `.csv` or `.jsonl`.
- **Live Eye-of-Ender Triangulator (`F3 + C`)**
  - Paste 2+ `F3 + C` lines (works with or without knowing the seed!) to plot throw rays on the map, triangulate the Starter Staircase chunk, and—when a seed is loaded—auto-match the exact End Portal Room offset so you can dig straight into the portal room.

## Benchmarks

Measured in release mode on a laptop with 16 CPU threads and an **NVIDIA GeForce RTX 3060 Laptop GPU (Vulkan)**:

| Workload | Speed |
| --- | --- |
| Full single-seed analysis (Spawn + all 128 biome-snapped strongholds + exact End Portals & eyes) | **~153 ms** |
| CPU Batch Scan — **10,000 seeds** (Ring 1, Cubiomes-verified hits) | **~54 ms** (**~186,000 seeds/sec**) |
| CPU Batch Scan — **1,000 seeds** (All 128 strongholds = 128,000 portals, Cubiomes-verified) | **~127 ms** (**>1,000,000 portals/sec**) |
| **GPU Hunter (`wgpu` Vulkan)** — **100,000,000 world seeds** (Ring 1, Cubiomes-verified 9+ eye hits) | **~130 ms** (**~771,000,000 seeds/sec**) |

## Quick Start

### Build from Source

Prerequisites: [Rust](https://rustup.rs/) (with MSVC/GCC C toolchain) and [Node.js](https://nodejs.org/).

```bash
cd frontend
npm install
npm run build
cd ..

cargo build --release
```

### Run the Web App

```bash
./target/release/t-seedling
```

Or on Windows, double-click **`launch.bat`** (opens `http://127.0.0.1:3847` automatically).

### Headless CLI Mode

```bash
# Inspect a single seed
t-seedling inspect 2040984539113960933 --top 15

# CPU batch scan (10,000 seeds)
t-seedling scan --count 10000 --min-eyes 6 --mode ring1

# GPU-accelerated hunt across 100 million seeds for 9+ eye portals
t-seedling gpu-hunt --seeds 100000000 --min-eyes 9
```

## License

MIT License — see [LICENSE](LICENSE). Includes vendored MIT-licensed `cubiomes` (`third_party/cubiomes/LICENSE`).
