#ifndef CUBIOMES_BRIDGE_H
#define CUBIOMES_BRIDGE_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct TsGenerator TsGenerator;

typedef struct {
    int32_t block_x;
    int32_t block_z;
    int32_t chunk_x;
    int32_t chunk_z;
    int32_t ring;
    int32_t ring_index;
    int32_t biome_id;
} TsStrongholdPos;

typedef struct {
    int32_t approx_x;
    int32_t approx_z;
    uint64_t lbr_seed;
    int32_t ring;
    int32_t ring_index;
} TsStrongholdCandidate;

typedef struct {
    int32_t struct_type;
    int32_t x;
    int32_t z;
    int32_t flags; /* bit 0: has End Ship (for End_City), bit 1: fixed gateway (for End_Gateway) */
} TsStructurePos;

/* Lifecycle */
TsGenerator* ts_gen_create(int mc_version, uint64_t seed);
TsGenerator* ts_gen_create_dim(int mc_version, int dim, uint64_t seed);
void ts_gen_reseed(TsGenerator* gen, int mc_version, uint64_t seed);
void ts_gen_reseed_dim(TsGenerator* gen, int mc_version, int dim, uint64_t seed);
void ts_gen_destroy(TsGenerator* gen);

/* Sequential stronghold finder (works for all MC versions) */
int ts_find_strongholds(const TsGenerator* gen, int max_count, TsStrongholdPos* out_buf);

/* Ultra-fast candidate enumeration for MC >= 1.19.3 (0 biome noise calls!) */
int ts_collect_stronghold_candidates(
    int mc_version,
    uint64_t seed,
    int max_count,
    TsStrongholdCandidate* out_buf
);

/* Snap a single MC >= 1.19.3 candidate to its exact biome-validated stronghold position. */
void ts_snap_stronghold(
    const TsGenerator* gen,
    const TsStrongholdCandidate* cand,
    int include_biome,
    TsStrongholdPos* out_pos
);

/* World spawn lookup (Overworld) */
void ts_get_spawn(const TsGenerator* gen, int32_t* out_x, int32_t* out_z);

/* Exact biome at block coordinate (x, y, z) in current generator's dimension */
int ts_get_biome_at(const TsGenerator* gen, int32_t x, int32_t y, int32_t z);

/* Render a biome tile directly into RGBA bytes (width * height * 4 bytes). */
int ts_render_biome_tile(
    const TsGenerator* gen,
    int scale,
    int32_t origin_x,
    int32_t origin_z,
    int32_t width,
    int32_t height,
    int32_t y_scaled,
    int border_shading,
    uint8_t* rgba_out
);

/* Structure queries (Overworld, Nether, End) */
int ts_find_structures_in_box(
    TsGenerator* gen,
    int struct_type,
    int32_t min_x,
    int32_t min_z,
    int32_t max_x,
    int32_t max_z,
    int max_out,
    TsStructurePos* out_buf
);

/* Early-exit check for Seed Hunter: returns 1 if a viable structure exists within radius of (cx, cz). */
int ts_has_structure_within_radius(
    TsGenerator* gen,
    int struct_type,
    int32_t center_x,
    int32_t center_z,
    int32_t radius,
    int32_t* out_x,
    int32_t* out_z
);

/* Fixed 20 End Gateways around the central End island */
int ts_get_fixed_end_gateways(int mc_version, uint64_t seed, TsStructurePos out_buf[20]);

/* Slime chunk check */
int ts_is_slime_chunk(uint64_t seed, int32_t chunk_x, int32_t chunk_z);

/* Metadata */
const char* ts_biome_name(int mc_version, int biome_id);
void ts_biome_color(int biome_id, uint8_t rgb_out[3]);
int ts_mc_version_from_str(const char* s);

#ifdef __cplusplus
}
#endif

#endif /* CUBIOMES_BRIDGE_H */
