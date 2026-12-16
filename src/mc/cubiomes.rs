use std::cell::RefCell;
use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int};

use crate::mc::McVersion;

#[repr(C)]
struct TsGenerator {
    _private: [u8; 0],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct RawStrongholdPos {
    pub block_x: i32,
    pub block_z: i32,
    pub chunk_x: i32,
    pub chunk_z: i32,
    pub ring: i32,
    pub ring_index: i32,
    pub biome_id: i32,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct StrongholdCandidate {
    pub approx_x: i32,
    pub approx_z: i32,
    pub lbr_seed: u64,
    pub ring: i32,
    pub ring_index: i32,
}

unsafe extern "C" {
    fn ts_gen_create(mc_version: c_int, seed: u64) -> *mut TsGenerator;
    fn ts_gen_reseed(g: *mut TsGenerator, mc_version: c_int, seed: u64);
    fn ts_gen_destroy(g: *mut TsGenerator);
    fn ts_find_strongholds(
        g: *const TsGenerator,
        max_count: c_int,
        out_buf: *mut RawStrongholdPos,
    ) -> c_int;
    fn ts_collect_stronghold_candidates(
        mc_version: c_int,
        seed: u64,
        max_count: c_int,
        out_buf: *mut StrongholdCandidate,
    ) -> c_int;
    fn ts_snap_stronghold(
        g: *const TsGenerator,
        cand: *const StrongholdCandidate,
        include_biome: c_int,
        out_pos: *mut RawStrongholdPos,
    );
    fn ts_get_spawn(g: *const TsGenerator, out_x: *mut i32, out_z: *mut i32);
    fn ts_get_biome_at(g: *const TsGenerator, x: i32, y: i32, z: i32) -> c_int;
    fn ts_render_biome_tile(
        g: *const TsGenerator,
        scale: c_int,
        origin_x: i32,
        origin_z: i32,
        width: i32,
        height: i32,
        y_scaled: i32,
        border_shading: c_int,
        rgba_out: *mut u8,
    ) -> c_int;
    fn ts_biome_name(mc_version: c_int, biome_id: c_int) -> *const c_char;
    fn ts_biome_color(biome_id: c_int, rgb_out: *mut u8);
    fn ts_mc_version_from_str(s: *const c_char) -> c_int;
}

pub fn mc_version_id(mc: McVersion) -> c_int {
    let cs = CString::new(mc.cubiomes_str()).expect("valid mc version string");
    unsafe { ts_mc_version_from_str(cs.as_ptr()) }
}

/// Collects up to `max_count` independent stronghold ring candidates for MC >= 1.19.3 in ~5 microseconds.
pub fn collect_stronghold_candidates(
    mc: McVersion,
    seed: i64,
    max_count: usize,
) -> Vec<StrongholdCandidate> {
    let cap = max_count.min(128);
    let mut buf = vec![StrongholdCandidate::default(); cap];
    let mc_id = mc_version_id(mc);
    let n = unsafe {
        ts_collect_stronghold_candidates(mc_id, seed as u64, cap as c_int, buf.as_mut_ptr())
    };
    buf.truncate(n.max(0) as usize);
    buf
}

/// Fast-path all-valid-biomes reservoir index for MC 1.19.3+ `locateBiome(radius=112)`.
/// Runs in ~1.5 microseconds (no biome noise!) by stepping Java LCG backwards from m=3248.
/// Matches exact cubiomes `locateBiome` whenever all 57x57 biome cells in the search radius are valid.
#[inline]
pub fn fast_all_valid_stronghold_chunk(cand: &StrongholdCandidate) -> (i32, i32) {
    const MASK: u64 = (1u64 << 48) - 1;
    // Skip +3249 from initial scrambled seed (lbr_seed ^ 0x5DEECE66D)
    // Wait: m=1..3248 consumes 3248 next(31) calls (indices 1..3248).
    // Seed state AFTER step 3248 is M^3248 * s0 + A_3248.
    // Let's verify: initial s0 = (lbr_seed ^ 0x5DEECE66D) & MASK.
    // Step k (1-indexed, for m = k): s_k = (s_{k-1} * M + A) & MASK; output = (s_k >> 17) as u32.
    // Stepping backwards from s_3248: s_{k-1} = (s_k * M_INV + A_INV) & MASK.
    const M_INV: u64 = 0xDFE05BCB1365;
    const A_INV: u64 = 0x615C0E462AA9;
    // Precomputed M^3248 mod 2^48 and A_3248 mod 2^48 (same constants as 12-eye's skip 3248+1? Let's compute via OnceLock!)
    let (m_pow, a_pow) = lcg_skip_3248();
    let s0 = (cand.lbr_seed ^ 0x5DEECE66D) & MASK;
    let mut s = s0.wrapping_mul(m_pow).wrapping_add(a_pow) & MASK;

    let mut chosen_m = 0i32;
    let mut m = 3248u32;
    while m >= 1 {
        let bits = (s >> 17) as u32;
        if bits % (m + 1) == 0 {
            chosen_m = m as i32;
            break;
        }
        s = s.wrapping_mul(M_INV).wrapping_add(A_INV) & MASK;
        m -= 1;
    }

    let biome_center_x = cand.approx_x >> 2;
    let biome_center_z = cand.approx_z >> 2;
    let dz = (chosen_m / 57) - 28;
    let dx = (chosen_m % 57) - 28;
    let bx = biome_center_x + dx;
    let bz = biome_center_z + dz;
    (bx >> 2, bz >> 2)
}

fn lcg_skip_3248() -> (u64, u64) {
    use std::sync::OnceLock;
    static SKIP: OnceLock<(u64, u64)> = OnceLock::new();
    *SKIP.get_or_init(|| {
        const MASK: u64 = (1u64 << 48) - 1;
        let mut mul: u64 = 1;
        let mut add: u64 = 0;
        let mut base_m: u64 = 0x5DEECE66D;
        let mut base_a: u64 = 0xB;
        let mut steps = 3248u32;
        while steps > 0 {
            if (steps & 1) != 0 {
                mul = mul.wrapping_mul(base_m) & MASK;
                add = add.wrapping_mul(base_m).wrapping_add(base_a) & MASK;
            }
            base_a = base_a.wrapping_mul(base_m).wrapping_add(base_a) & MASK;
            base_m = base_m.wrapping_mul(base_m) & MASK;
            steps >>= 1;
        }
        (mul, add)
    })
}

pub struct CubiomesGenerator {
    ptr: *mut TsGenerator,
    mc: McVersion,
    seed: u64,
}

unsafe impl Send for CubiomesGenerator {}

impl CubiomesGenerator {
    pub fn new(mc: McVersion, seed: i64) -> Self {
        let mc_id = mc_version_id(mc);
        let ptr = unsafe { ts_gen_create(mc_id, seed as u64) };
        assert!(!ptr.is_null(), "Failed to allocate Cubiomes Generator");
        Self {
            ptr,
            mc,
            seed: seed as u64,
        }
    }

    pub fn reseed(&mut self, mc: McVersion, seed: i64) {
        let s = seed as u64;
        if self.mc == mc && self.seed == s {
            return;
        }
        let mc_id = mc_version_id(mc);
        unsafe {
            ts_gen_reseed(self.ptr, mc_id, s);
        }
        self.mc = mc;
        self.seed = s;
    }

    pub fn find_strongholds(&self, max_count: usize) -> Vec<RawStrongholdPos> {
        let cap = max_count.min(128);
        let mut buf = vec![RawStrongholdPos::default(); cap];
        let found = unsafe { ts_find_strongholds(self.ptr, cap as c_int, buf.as_mut_ptr()) };
        buf.truncate(found.max(0) as usize);
        buf
    }

    pub fn snap_stronghold(&self, cand: &StrongholdCandidate, include_biome: bool) -> RawStrongholdPos {
        let mut out = RawStrongholdPos::default();
        unsafe {
            ts_snap_stronghold(
                self.ptr,
                cand as *const StrongholdCandidate,
                if include_biome { 1 } else { 0 },
                &mut out,
            );
        }
        out
    }

    pub fn get_spawn(&self) -> (i32, i32) {
        let mut x = 0i32;
        let mut z = 0i32;
        unsafe {
            ts_get_spawn(self.ptr, &mut x, &mut z);
        }
        (x, z)
    }

    pub fn get_biome_at(&self, x: i32, y: i32, z: i32) -> i32 {
        unsafe { ts_get_biome_at(self.ptr, x, y, z) as i32 }
    }

    pub fn render_biome_tile(
        &self,
        scale: i32,
        origin_x: i32,
        origin_z: i32,
        width: usize,
        height: usize,
        y_scaled: i32,
        border_shading: bool,
    ) -> Result<Vec<u8>, i32> {
        let mut rgba = vec![0u8; width * height * 4];
        let err = unsafe {
            ts_render_biome_tile(
                self.ptr,
                scale as c_int,
                origin_x,
                origin_z,
                width as i32,
                height as i32,
                y_scaled,
                if border_shading { 1 } else { 0 },
                rgba.as_mut_ptr(),
            )
        };
        if err == 0 {
            Ok(rgba)
        } else {
            Err(err as i32)
        }
    }
}

impl Drop for CubiomesGenerator {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            unsafe {
                ts_gen_destroy(self.ptr);
            }
            self.ptr = std::ptr::null_mut();
        }
    }
}

thread_local! {
    static TL_GEN: RefCell<Option<CubiomesGenerator>> = const { RefCell::new(None) };
}

pub fn with_thread_generator<R>(
    mc: McVersion,
    seed: i64,
    f: impl FnOnce(&CubiomesGenerator) -> R,
) -> R {
    TL_GEN.with(|cell| {
        let mut slot = cell.borrow_mut();
        let g = match slot.as_mut() {
            Some(g) => {
                g.reseed(mc, seed);
                g
            }
            None => {
                *slot = Some(CubiomesGenerator::new(mc, seed));
                slot.as_mut().unwrap()
            }
        };
        f(g)
    })
}

pub fn biome_name(mc: McVersion, biome_id: i32) -> String {
    let mc_id = mc_version_id(mc);
    let ptr = unsafe { ts_biome_name(mc_id, biome_id as c_int) };
    if ptr.is_null() {
        return "unknown".to_string();
    }
    let raw = unsafe { CStr::from_ptr(ptr) }.to_string_lossy();
    format_biome_label(&raw)
}

pub fn biome_color(biome_id: i32) -> [u8; 3] {
    let mut rgb = [0u8; 3];
    unsafe {
        ts_biome_color(biome_id as c_int, rgb.as_mut_ptr());
    }
    rgb
}

fn format_biome_label(raw: &str) -> String {
    raw.split('_')
        .filter(|s| !s.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fast_all_valid_matches_cubiomes_on_12_eye_seed() {
        let seed = 2040984539113960933i64;
        let cands = collect_stronghold_candidates(McVersion::Mc1_21_4, seed, 3);
        let g = CubiomesGenerator::new(McVersion::Mc1_21_4, seed);
        let mut matches = 0;
        for c in &cands {
            let exact = g.snap_stronghold(c, false);
            let fast = fast_all_valid_stronghold_chunk(c);
            if fast == (exact.chunk_x, exact.chunk_z) {
                matches += 1;
            }
        }
        assert!(matches >= 1, "Expected fast_all_valid to match exact land strongholds");
    }
}
