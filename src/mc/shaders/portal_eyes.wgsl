// T-Seedling GPU Compute Shader — Exact Minecraft 1.19.3–1.21.4+ End Portal Eye Solver
// Evaluates all 65,536 upper-16-bit world seeds for every clean 48-bit structure layout in parallel!

struct LayoutInput {
    struct_seed_lo: u32,
    struct_seed_hi16: u32, // lower 16 bits hold bits 32..47 of structure seed
    portal_bx: i32,        // portal_chunk_x << 4
    portal_bz: i32,        // portal_chunk_z << 4
};

struct Params {
    layout_count: u32,
    min_eyes: u32,
    salt_lo: u32,
    salt_hi: u32,
    max_outputs: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
};

struct HitOutput {
    layout_idx: u32,
    hi16: u32,
    eye_count: u32,
    eye_mask: u32,
};

struct OutputBuffer {
    count: atomic<u32>,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
    hits: array<HitOutput>,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> skip_lut: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read> layouts: array<LayoutInput>;
@group(0) @binding(3) var<storage, read_write> output_buf: OutputBuffer;

// --- Exact 64-bit unsigned integer arithmetic via vec2<u32>(lo, hi) ---

fn u64_add(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    let lo = a.x + b.x;
    let carry = select(0u, 1u, lo < a.x);
    return vec2<u32>(lo, a.y + b.y + carry);
}

fn u32_mul_hi(a: u32, b: u32) -> u32 {
    let a0 = a & 0xFFFFu;
    let a1 = a >> 16u;
    let b0 = b & 0xFFFFu;
    let b1 = b >> 16u;
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let mid = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
    return p11 + (p01 >> 16u) + (p10 >> 16u) + (mid >> 16u);
}

fn u64_mul(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    let lo = a.x * b.x;
    let hi = u32_mul_hi(a.x, b.x) + a.x * b.y + a.y * b.x;
    return vec2<u32>(lo, hi);
}

fn u64_shr(a: vec2<u32>, s: u32) -> vec2<u32> {
    // Assumes 1 <= s <= 31
    return vec2<u32>((a.x >> s) | (a.y << (32u - s)), a.y >> s);
}

fn u64_shl(a: vec2<u32>, s: u32) -> vec2<u32> {
    // Assumes 1 <= s <= 31
    return vec2<u32>(a.x << s, (a.y << s) | (a.x >> (32u - s)));
}

fn u64_rol_lt32(a: vec2<u32>, s: u32) -> vec2<u32> {
    let rs = 32u - s;
    return vec2<u32>((a.x << s) | (a.y >> rs), (a.y << s) | (a.x >> rs));
}

fn u64_rol_49(a: vec2<u32>) -> vec2<u32> {
    // rol(49) == rol(17) with lo/hi swapped
    let swapped = vec2<u32>(a.y, a.x);
    return u64_rol_lt32(swapped, 17u);
}

fn mix64(u_in: vec2<u32>) -> vec2<u32> {
    let mix1 = vec2<u32>(0x1ce4e5b9u, 0xbf58476du);
    let mix2 = vec2<u32>(0x133111ebu, 0x94d049bbu);
    var u = u64_mul(u_in ^ u64_shr(u_in, 30u), mix1);
    u = u64_mul(u ^ u64_shr(u, 27u), mix2);
    return u ^ u64_shr(u, 31u);
}

struct Xrsr {
    lo: vec2<u32>,
    hi: vec2<u32>,
};

fn xrsr_seed(seed: vec2<u32>) -> Xrsr {
    let silver = vec2<u32>(0xf3bcc909u, 0x6a09e667u);
    let golden = vec2<u32>(0x7f4a7c15u, 0x9e3779b9u);
    let s = seed ^ silver;
    var lo = mix64(s);
    var hi = mix64(u64_add(s, golden));
    if ((lo.x | lo.y | hi.x | hi.y) == 0u) {
        lo = golden;
        hi = silver;
    }
    return Xrsr(lo, hi);
}

fn xrsr_next_u64(rng: ptr<function, Xrsr>) -> vec2<u32> {
    let lo = (*rng).lo;
    let hi = (*rng).hi;
    let res = u64_add(u64_rol_lt32(u64_add(lo, hi), 17u), lo);
    let hi2 = hi ^ lo;
    let lo2 = u64_rol_49(lo) ^ hi2 ^ u64_shl(hi2, 21u);
    let hi3 = u64_rol_lt32(hi2, 28u);
    (*rng).lo = lo2;
    (*rng).hi = hi3;
    return res;
}

fn xrsr_worldgen_long(rng: ptr<function, Xrsr>) -> vec2<u32> {
    // WorldgenRandom.nextLong() calls nextBits(32) twice and computes ((i64)a << 32) + (i64)b
    let a = xrsr_next_u64(rng).y;
    let b = xrsr_next_u64(rng).y;
    let hi = a - select(0u, 1u, (b & 0x80000000u) != 0u);
    return vec2<u32>(b, hi);
}

fn i32_to_u64(v: i32) -> vec2<u32> {
    let lo = bitcast<u32>(v);
    let hi = select(0u, 0xFFFFFFFFu, v < 0);
    return vec2<u32>(lo, hi);
}

fn skip_760(rng: Xrsr) -> Xrsr {
    var acc = vec4<u32>(0u, 0u, 0u, 0u);
    let w0 = rng.lo.x;
    let w1 = rng.lo.y;
    let w2 = rng.hi.x;
    let w3 = rng.hi.y;

    acc ^= skip_lut[0u * 256u + (w0 & 0xFFu)];
    acc ^= skip_lut[1u * 256u + ((w0 >> 8u) & 0xFFu)];
    acc ^= skip_lut[2u * 256u + ((w0 >> 16u) & 0xFFu)];
    acc ^= skip_lut[3u * 256u + ((w0 >> 24u) & 0xFFu)];

    acc ^= skip_lut[4u * 256u + (w1 & 0xFFu)];
    acc ^= skip_lut[5u * 256u + ((w1 >> 8u) & 0xFFu)];
    acc ^= skip_lut[6u * 256u + ((w1 >> 16u) & 0xFFu)];
    acc ^= skip_lut[7u * 256u + ((w1 >> 24u) & 0xFFu)];

    acc ^= skip_lut[8u * 256u + (w2 & 0xFFu)];
    acc ^= skip_lut[9u * 256u + ((w2 >> 8u) & 0xFFu)];
    acc ^= skip_lut[10u * 256u + ((w2 >> 16u) & 0xFFu)];
    acc ^= skip_lut[11u * 256u + ((w2 >> 24u) & 0xFFu)];

    acc ^= skip_lut[12u * 256u + (w3 & 0xFFu)];
    acc ^= skip_lut[13u * 256u + ((w3 >> 8u) & 0xFFu)];
    acc ^= skip_lut[14u * 256u + ((w3 >> 16u) & 0xFFu)];
    acc ^= skip_lut[15u * 256u + ((w3 >> 24u) & 0xFFu)];

    return Xrsr(vec2<u32>(acc.x, acc.y), vec2<u32>(acc.z, acc.w));
}

@compute @workgroup_size(256)
fn main(
    @builtin(global_invocation_id) gid: vec3<u32>,
) {
    // 2D dispatch: gid.x in [0..65535] is hi16, gid.y in [0..layout_count-1] is layout_idx
    let hi16 = gid.x;
    let layout_idx = gid.y;
    if (hi16 >= 65536u || layout_idx >= params.layout_count) {
        return;
    }

    let inp = layouts[layout_idx];
    let world_seed = vec2<u32>(
        inp.struct_seed_lo,
        (inp.struct_seed_hi16 & 0xFFFFu) | (hi16 << 16u)
    );

    // Compute exact decoration_seed(world_seed, portal_cx, portal_cz)
    var r0 = xrsr_seed(world_seed);
    var a = xrsr_worldgen_long(&r0);
    a.x |= 1u;
    var b = xrsr_worldgen_long(&r0);
    b.x |= 1u;

    let bx = i32_to_u64(inp.portal_bx);
    let bz = i32_to_u64(inp.portal_bz);
    let dec = u64_add(u64_mul(bx, a), u64_mul(bz, b)) ^ world_seed;

    // Seed feature RNG (decoration_seed + 40019) and O(1) jump 760 steps
    let feat_seed = u64_add(dec, vec2<u32>(params.salt_lo, params.salt_hi));
    var rng = skip_760(xrsr_seed(feat_seed));

    // Roll all 12 End Portal Frame eyes: nextFloat() > 0.9f32 <=> (u64 >> 40) >= 15099495u
    var eyes = 0u;
    var mask = 0u;
    for (var i = 0u; i < 12u; i = i + 1u) {
        let v = xrsr_next_u64(&rng);
        if ((v.y >> 8u) >= 15099495u) {
            eyes = eyes + 1u;
            mask |= (1u << i);
        }
    }

    if (eyes >= params.min_eyes) {
        let slot = atomicAdd(&output_buf.count, 1u);
        if (slot < params.max_outputs) {
            output_buf.hits[slot] = HitOutput(layout_idx, hi16, eyes, mask);
        }
    }
}
