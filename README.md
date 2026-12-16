# T-Seedling

**Ultra-fast Minecraft Java Edition biome map & 128 End Portal Eye-of-Ender analyzer**, powered by native C ([Cubiomes](https://github.com/Cubitect/cubiomes)) + multi-threaded Rust + a modern interactive HTML5 Canvas web UI embedded into a single binary.

## Key Features

- **Interactive Multi-Scale Biome Map** (like Seedfinder / Chunkbase)
  - Native Cubiomes C tile renderer supporting zoom scales `1:1`, `1:4`, `1:16`, `1:64`, and `1:256` with seamless biome contours and in-memory LRU tile caching.
  - Live cartographic HUD displaying Overworld `(X, Z)`, Nether `(X/8, Z/8)`, Chunk `(cX, cZ)`, and exact surface biome under the cursor.
  - Toggleable overlays: **128 End Portals**, **Stronghold Rings 1–8**, **Coordinate Grid**, **World Spawn**, **Biome Contours**, and **Eye Count Labels**.
- **Exact 128 End Portal & Eye-of-Ender Solver**
  - Computes all 128 biome-snapped Strongholds in parallel across all CPU cores.
  - Simulates vanilla `StrongholdPieces` room layouts, exact `moveBelowSeaLevel` Y coordinates, and exact per-chunk `Xoroshiro128++` (`decoration_seed + 40019`, O(1) 760-step GF(2) jump) / `LegacyRandom` eye rolls across all 12 End Portal Frame blocks (including portals straddling chunk boundaries).
  - Verified block-exact against known natural 12-eye pre-lit seeds:
    - `2040984539113960933` → `(1371, -2, 1419)` — **12/12 Pre-Lit**
    - `2598577000427963780` → `(633, -21, 1367)` — **12/12 Pre-Lit**
  - Click any portal on the map or in the sorted sidebar list to smoothly fly to it and inspect its **visual 12-frame End Portal diagram**, copy `/tp @s X Y Z` or Nether coordinates, and see exact chunk cleanliness status.
- **Built to Scale to Thousands / Millions of Seeds**
  - Multi-threaded **Batch Scanner** available both in the Web UI and CLI.
  - Uses a two-stage pipeline: ~2 µs all-valid-biomes fast pre-filter + O(1) 760-step Xoroshiro jump, followed by full Cubiomes biome-snap verification on every candidate hit.
  - Supports **Java Edition 1.21.4, 1.21.1, 1.20.6, 1.19.4, 1.19.2, 1.18.2, and 1.16.1**, plus both 64-bit numeric and text seeds (exact Java `String.hashCode()`).

## Benchmarks

Measured in release mode on a single desktop CPU:

| Workload | Speed |
| --- | --- |
| Full single-seed analysis (Spawn + all 128 biome-snapped strongholds + exact End Portals & Eyes) | **~150 ms** |
| Batch scan — **10,000 seeds** (Ring 1, Cubiomes-verified hits) | **~54 ms** (**~186,000 seeds/sec**, ~558k portals/sec) |
| Batch scan — **1,000 seeds** (All 128 strongholds = 128,000 portals, Cubiomes-verified hits) | **~127 ms** (**~7,850 seeds/sec**, **>1,000,000 portals/sec**) |

## Quick Start

### 1. Build from Source

Prerequisites: [Rust](https://rustup.rs/) (with MSVC/GCC C toolchain) and [Node.js](https://nodejs.org/).

```bash
# Build the frontend bundle (embedded into the Rust binary)
cd frontend
npm install
npm run build
cd ..

# Build the unified native release executable
cargo build --release
```

### 2. Run the Web App

```bash
# Starts local server on http://127.0.0.1:3847 and opens your browser automatically
./target/release/t-seedling
```

Or on Windows, simply double-click **`launch.bat`**.

### 3. Headless CLI Mode (for scripting & mass scanning)

```bash
# Inspect a single seed (prints all top End Portals sorted by Eyes of Ender)
t-seedling inspect 2040984539113960933 --top 15

# Emit full JSON for downstream pipelines
t-seedling inspect "T-Seedling" --mc 1.21.4 --json

# Scan 50,000 seeds for >= 7-eye portals in Ring 1 (Cubiomes-verified)
t-seedling scan --count 50000 --min-eyes 7 --mode ring1

# Scan 2,000 seeds across ALL 128 strongholds (256,000 portals)
t-seedling scan --count 2000 --min-eyes 7 --mode all128 --only-exact
```

## Architecture

- `third_party/cubiomes/` — Vendored MIT-licensed [Cubitect/cubiomes](https://github.com/Cubitect/cubiomes) C library.
- `c_bridge/` — Minimal C FFI layer exposing parallel stronghold candidate snapping, world spawn, and seamless contour-shaded biome tile rendering.
- `src/mc/` — Rust engine (`rng.rs` with 16×256 byte-LUT O(1) 760-step Xoroshiro jump, `stronghold.rs` vanilla `StrongholdPieces` & 12-frame eye solver, `scanner.rs` Rayon parallel analyzer & two-stage turbo batch scanner).
- `src/server/` — Axum HTTP API (`/api/analyze`, `/api/tile`, `/api/biome`, `/api/scan`, `/api/presets`) with concurrent LRU tile & analysis caches and embedded frontend assets (`rust-embed`).
- `frontend/` — Vite + React + TypeScript + Tailwind CSS interactive map & inspector UI.

## License

MIT License — see [LICENSE](LICENSE). Includes vendored MIT-licensed `cubiomes` (`third_party/cubiomes/LICENSE`).
