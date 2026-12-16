#include "cubiomes_bridge.h"

#include <stdlib.h>
#include <string.h>

#include "finders.h"
#include "generator.h"
#include "util.h"

struct TsGenerator {
    Generator g;
    int mc;
    uint64_t seed;
    uint64_t sh_valid_b;
    uint64_t sh_valid_m;
};

static unsigned char g_biome_colors[256][3];
static int g_colors_initialized = 0;

static void ensure_colors(void) {
    if (!g_colors_initialized) {
        initBiomeColors(g_biome_colors);
        g_colors_initialized = 1;
    }
}

static void cache_stronghold_biomes(TsGenerator* gen) {
    uint64_t validB = 0, validM = 0;
    for (int i = 0; i < 64; i++) {
        if (isStrongholdBiome(gen->mc, i))
            validB |= (1ULL << i);
        if (isStrongholdBiome(gen->mc, i + 128))
            validM |= (1ULL << i);
    }
    gen->sh_valid_b = validB;
    gen->sh_valid_m = validM;
}

TsGenerator* ts_gen_create(int mc_version, uint64_t seed) {
    ensure_colors();
    TsGenerator* gen = (TsGenerator*)malloc(sizeof(TsGenerator));
    if (!gen) return NULL;
    gen->mc = mc_version;
    gen->seed = seed;
    setupGenerator(&gen->g, mc_version, 0);
    applySeed(&gen->g, DIM_OVERWORLD, seed);
    cache_stronghold_biomes(gen);
    return gen;
}

void ts_gen_reseed(TsGenerator* gen, int mc_version, uint64_t seed) {
    if (!gen) return;
    if (gen->mc != mc_version) {
        gen->mc = mc_version;
        setupGenerator(&gen->g, mc_version, 0);
        cache_stronghold_biomes(gen);
    }
    gen->seed = seed;
    applySeed(&gen->g, DIM_OVERWORLD, seed);
}

void ts_gen_destroy(TsGenerator* gen) {
    free(gen);
}

int ts_find_strongholds(const TsGenerator* gen, int max_count, TsStrongholdPos* out_buf) {
    if (!gen || !out_buf || max_count <= 0) return 0;

    StrongholdIter sh;
    initFirstStronghold(&sh, gen->mc, gen->seed);

    int count = 0;
    while (count < max_count) {
        int ring = sh.ringnum;
        int ring_idx = sh.ringidx;
        int rem = nextStronghold(&sh, &gen->g);
        if (rem <= 0) break;

        TsStrongholdPos* dst = &out_buf[count];
        dst->block_x = sh.pos.x;
        dst->block_z = sh.pos.z;
        dst->chunk_x = sh.pos.x >> 4;
        dst->chunk_z = sh.pos.z >> 4;
        dst->ring = ring;
        dst->ring_index = ring_idx;
        dst->biome_id = getBiomeAt(&gen->g, 4, sh.pos.x >> 2, 79, sh.pos.z >> 2);
        count++;
    }
    return count;
}

int ts_collect_stronghold_candidates(
    int mc_version,
    uint64_t seed,
    int max_count,
    TsStrongholdCandidate* out_buf
) {
    if (!out_buf || max_count <= 0 || mc_version <= MC_1_19_2) return 0;

    StrongholdIter sh;
    initFirstStronghold(&sh, mc_version, seed);

    int count = 0;
    while (count < max_count) {
        TsStrongholdCandidate* c = &out_buf[count];
        c->approx_x = sh.nextapprox.x;
        c->approx_z = sh.nextapprox.z;
        c->ring = sh.ringnum;
        c->ring_index = sh.ringidx;

        /* Capture exact locateBiome seed before advancing sh without biome check */
        uint64_t tmp = sh.rnds;
        c->lbr_seed = (uint64_t)nextLong(&tmp);

        int rem = nextStronghold(&sh, NULL);
        if (rem <= 0) break;
        count++;
    }
    return count;
}

void ts_snap_stronghold(
    const TsGenerator* gen,
    const TsStrongholdCandidate* cand,
    int include_biome,
    TsStrongholdPos* out_pos
) {
    if (!gen || !cand || !out_pos) return;

    uint64_t lbr;
    setSeed(&lbr, cand->lbr_seed);
    Pos p = locateBiome(
        &gen->g,
        cand->approx_x,
        0,
        cand->approx_z,
        112,
        gen->sh_valid_b,
        gen->sh_valid_m,
        &lbr,
        NULL
    );
    p.x = (p.x & ~15) + 4;
    p.z = (p.z & ~15) + 4;

    out_pos->block_x = p.x;
    out_pos->block_z = p.z;
    out_pos->chunk_x = p.x >> 4;
    out_pos->chunk_z = p.z >> 4;
    out_pos->ring = cand->ring;
    out_pos->ring_index = cand->ring_index;
    out_pos->biome_id = include_biome
        ? getBiomeAt(&gen->g, 4, p.x >> 2, 79, p.z >> 2)
        : -1;
}

void ts_get_spawn(const TsGenerator* gen, int32_t* out_x, int32_t* out_z) {
    if (!gen || !out_x || !out_z) return;
    Pos p = getSpawn(&gen->g);
    *out_x = p.x;
    *out_z = p.z;
}

int ts_get_biome_at(const TsGenerator* gen, int32_t x, int32_t y, int32_t z) {
    if (!gen) return -1;
    if (gen->mc >= MC_1_18) {
        return getBiomeAt(&gen->g, 4, x >> 2, y >> 2, z >> 2);
    }
    return getBiomeAt(&gen->g, 1, x, y, z);
}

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
) {
    if (!gen || !rgba_out || width <= 0 || height <= 0) return -1;
    ensure_colors();

    int pad = border_shading ? 1 : 0;
    int qw = width + pad;
    int qh = height + pad;

    Range r;
    r.scale = scale;
    r.x = origin_x;
    r.z = origin_z;
    r.sx = qw;
    r.sz = qh;
    r.y = y_scaled;
    r.sy = 1;

    int* cache = allocCache(&gen->g, r);
    if (!cache) return -2;

    int err = genBiomes(&gen->g, cache, r);
    if (err != 0) {
        free(cache);
        return err;
    }

    for (int z = 0; z < height; z++) {
        const int* row = cache + (size_t)z * (size_t)qw;
        const int* next_row = border_shading ? (cache + (size_t)(z + 1) * (size_t)qw) : row;
        uint8_t* out_row = rgba_out + (size_t)z * (size_t)width * 4;

        for (int x = 0; x < width; x++) {
            int id = row[x];
            unsigned int idx = (id >= 0 && id < 256) ? (unsigned int)id : 0u;
            uint8_t cr = g_biome_colors[idx][0];
            uint8_t cg = g_biome_colors[idx][1];
            uint8_t cb = g_biome_colors[idx][2];

            if (border_shading) {
                int right_diff = (row[x + 1] != id);
                int down_diff = (next_row[x] != id);
                if (right_diff || down_diff) {
                    cr = (uint8_t)((cr * 224) >> 8);
                    cg = (uint8_t)((cg * 224) >> 8);
                    cb = (uint8_t)((cb * 224) >> 8);
                }
            }

            size_t o = (size_t)x * 4;
            out_row[o + 0] = cr;
            out_row[o + 1] = cg;
            out_row[o + 2] = cb;
            out_row[o + 3] = 255;
        }
    }

    free(cache);
    return 0;
}

const char* ts_biome_name(int mc_version, int biome_id) {
    const char* name = biome2str(mc_version, biome_id);
    return name ? name : "unknown";
}

void ts_biome_color(int biome_id, uint8_t rgb_out[3]) {
    ensure_colors();
    unsigned int idx = (biome_id >= 0 && biome_id < 256) ? (unsigned int)biome_id : 0u;
    rgb_out[0] = g_biome_colors[idx][0];
    rgb_out[1] = g_biome_colors[idx][1];
    rgb_out[2] = g_biome_colors[idx][2];
}

int ts_mc_version_from_str(const char* s) {
    if (!s) return MC_1_21_3;
    int v = str2mc(s);
    return v == MC_UNDEF ? MC_1_21_3 : v;
}
