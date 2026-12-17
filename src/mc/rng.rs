use std::sync::OnceLock;

/// Exact Java `java.util.Random` / Minecraft `LegacyRandomSource` 48-bit LCG.
#[derive(Debug, Clone, Copy)]
pub struct JavaRandom {
    seed: u64,
}

impl JavaRandom {
    const MULTIPLIER: u64 = 0x5DEECE66D;
    const ADDEND: u64 = 0xB;
    const MASK: u64 = (1u64 << 48) - 1;

    #[inline]
    pub fn new(seed: i64) -> Self {
        Self {
            seed: ((seed as u64) ^ Self::MULTIPLIER) & Self::MASK,
        }
    }

    #[inline]
    pub fn set_seed(&mut self, seed: i64) {
        self.seed = ((seed as u64) ^ Self::MULTIPLIER) & Self::MASK;
    }

    #[inline]
    pub fn next(&mut self, bits: u32) -> i32 {
        self.seed = self.seed.wrapping_mul(Self::MULTIPLIER).wrapping_add(Self::ADDEND) & Self::MASK;
        (self.seed >> (48 - bits)) as i32
    }

    #[inline]
    pub fn next_int_bounded(&mut self, bound: i32) -> i32 {
        debug_assert!(bound > 0);
        let r = self.next(31);
        let m = bound - 1;
        if (bound & m) == 0 {
            (((bound as i64).wrapping_mul(r as i64)) >> 31) as i32
        } else {
            let mut u = r;
            let mut val = u % bound;
            while u.wrapping_sub(val).wrapping_add(m) < 0 {
                u = self.next(31);
                val = u % bound;
            }
            val
        }
    }

    #[inline]
    pub fn next_long(&mut self) -> i64 {
        let hi = self.next(32) as i64;
        let lo = self.next(32) as i64;
        (hi << 32).wrapping_add(lo)
    }

    #[inline]
    pub fn next_boolean(&mut self) -> bool {
        self.next(1) != 0
    }

    #[inline]
    pub fn next_float(&mut self) -> f32 {
        (self.next(24) as f32) * (1.0 / ((1u32 << 24) as f32))
    }

    #[inline]
    pub fn set_large_feature_seed(&mut self, world_seed: i64, chunk_x: i32, chunk_z: i32) {
        self.set_seed(world_seed);
        let a = self.next_long();
        let b = self.next_long();
        let s = (chunk_x as i64)
            .wrapping_mul(a)
            ^ (chunk_z as i64).wrapping_mul(b)
            ^ world_seed;
        self.set_seed(s);
    }

    #[inline]
    pub fn set_decoration_seed(&mut self, world_seed: i64, block_x: i32, block_z: i32) -> i64 {
        self.set_seed(world_seed);
        let a = self.next_long() | 1;
        let b = self.next_long() | 1;
        let s = (block_x as i64)
            .wrapping_mul(a)
            .wrapping_add((block_z as i64).wrapping_mul(b))
            ^ world_seed;
        self.set_seed(s);
        s
    }

    #[inline]
    pub fn set_feature_seed(&mut self, decoration_seed: i64, salt: u64) {
        self.set_seed(decoration_seed.wrapping_add(salt as i64));
    }
}

/// Exact Minecraft `XoroshiroRandomSource` (Xoroshiro128++ with SplitMix64 seeding).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Xoroshiro128pp {
    pub lo: u64,
    pub hi: u64,
}

const XRSR_MIX1: u64 = 0xbf58476d1ce4e5b9;
const XRSR_MIX2: u64 = 0x94d049bb133111eb;
const XRSR_SILVER_RATIO: u64 = 0x6a09e667f3bcc909;
const XRSR_GOLDEN_RATIO: u64 = 0x9e3779b97f4a7c15;

#[inline]
fn mix64(mut u: u64) -> u64 {
    u = (u ^ (u >> 30)).wrapping_mul(XRSR_MIX1);
    u = (u ^ (u >> 27)).wrapping_mul(XRSR_MIX2);
    u ^ (u >> 31)
}

impl Xoroshiro128pp {
    #[inline]
    pub fn from_seed(seed: u64) -> Self {
        let s = seed ^ XRSR_SILVER_RATIO;
        let lo = mix64(s);
        let hi = mix64(s.wrapping_add(XRSR_GOLDEN_RATIO));
        // Minecraft's Xoroshiro128PlusPlus guards against (0, 0) state
        if (lo | hi) == 0 {
            Self {
                lo: XRSR_GOLDEN_RATIO,
                hi: XRSR_SILVER_RATIO,
            }
        } else {
            Self { lo, hi }
        }
    }

    #[inline]
    pub fn step(&mut self) {
        self.hi ^= self.lo;
        self.lo = self.lo.rotate_left(49) ^ self.hi ^ (self.hi << 21);
        self.hi = self.hi.rotate_left(28);
    }

    #[inline]
    pub fn next_u64(&mut self) -> u64 {
        let res = self.lo.wrapping_add(self.hi).rotate_left(17).wrapping_add(self.lo);
        self.step();
        res
    }

    #[inline]
    pub fn next_bits(&mut self, bits: u32) -> i32 {
        ((self.next_u64() as i64) >> (64 - bits)) as i32
    }

    /// Matches `WorldgenRandom.nextLong()` (2x 32-bit `nextBits(32)` calls, used in `setDecorationSeed`).
    #[inline]
    pub fn next_worldgen_long(&mut self) -> i64 {
        let hi = self.next_bits(32) as i64;
        let lo = self.next_bits(32) as i64;
        (hi << 32).wrapping_add(lo)
    }

    /// Exact Minecraft `XoroshiroRandomSource.nextFloat()`: upper 24 bits * 2^-24.
    #[inline]
    pub fn next_float(&mut self) -> f32 {
        ((self.next_u64() >> 40) as f32) * (1.0 / ((1u32 << 24) as f32))
    }

    /// Exact Minecraft 1.18+ `WorldgenRandom(XoroshiroRandomSource).setDecorationSeed(worldSeed, blockX, blockZ)`.
    #[inline]
    pub fn decoration_seed(world_seed: i64, chunk_x: i32, chunk_z: i32) -> u64 {
        let mut rng = Self::from_seed(world_seed as u64);
        let a = (rng.next_worldgen_long() as u64) | 1;
        let b = (rng.next_worldgen_long() as u64) | 1;
        let bx = ((chunk_x as i64) << 4) as u64;
        let bz = ((chunk_z as i64) << 4) as u64;
        bx.wrapping_mul(a).wrapping_add(bz.wrapping_mul(b)) ^ (world_seed as u64)
    }

    /// O(1) exact 760-step linear GF(2) jump using a precomputed 16x256 byte lookup table.
    /// Equivalent to calling `next_float()` 760 times, in ~10 nanoseconds!
    #[inline]
    pub fn skip_760(&mut self) {
        let lut = skip_760_lut();
        let lo = self.lo;
        let hi = self.hi;
        let mut out_lo = 0u64;
        let mut out_hi = 0u64;

        for byte_idx in 0..8 {
            let b = ((lo >> (byte_idx * 8)) & 0xFF) as usize;
            let entry = lut[byte_idx][b];
            out_lo ^= entry.0;
            out_hi ^= entry.1;
        }
        for byte_idx in 0..8 {
            let b = ((hi >> (byte_idx * 8)) & 0xFF) as usize;
            let entry = lut[8 + byte_idx][b];
            out_lo ^= entry.0;
            out_hi ^= entry.1;
        }

        self.lo = out_lo;
        self.hi = out_hi;
    }
}

/// 16 byte positions * 256 byte values -> (lo, hi) contribution after 760 Xoroshiro128++ steps.
type SkipByteLut = [[(u64, u64); 256]; 16];

fn skip_760_lut() -> &'static SkipByteLut {
    static LUT: OnceLock<Box<SkipByteLut>> = OnceLock::new();
    LUT.get_or_init(|| {
        // Compute exact 128 basis vectors stepped 760 times
        let mut basis = [(0u64, 0u64); 128];
        for bit in 0..128 {
            let mut s = if bit < 64 {
                Xoroshiro128pp {
                    lo: 1u64 << bit,
                    hi: 0,
                }
            } else {
                Xoroshiro128pp {
                    lo: 0,
                    hi: 1u64 << (bit - 64),
                }
            };
            for _ in 0..760 {
                s.step();
            }
            basis[bit] = (s.lo, s.hi);
        }

        let mut table = Box::new([[(0u64, 0u64); 256]; 16]);
        for byte_idx in 0..16 {
            let base_bit = byte_idx * 8;
            for val in 1..256usize {
                let mut acc_lo = 0u64;
                let mut acc_hi = 0u64;
                for b in 0..8 {
                    if (val & (1 << b)) != 0 {
                        acc_lo ^= basis[base_bit + b].0;
                        acc_hi ^= basis[base_bit + b].1;
                    }
                }
                table[byte_idx][val] = (acc_lo, acc_hi);
            }
        }
        table
    })
}

/// Returns the precomputed 16x256 (4096 entries) 760-step Xoroshiro128++ jump table
/// packed as `[lo_low32, lo_high32, hi_low32, hi_high32]` for direct upload to GPU compute shaders.
pub fn skip_760_lut_gpu_words() -> Vec<[u32; 4]> {
    let lut = skip_760_lut();
    let mut flat = Vec::with_capacity(16 * 256);
    for byte_idx in 0..16 {
        for val in 0..256 {
            let (lo, hi) = lut[byte_idx][val];
            flat.push([
                lo as u32,
                (lo >> 32) as u32,
                hi as u32,
                (hi >> 32) as u32,
            ]);
        }
    }
    flat
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_skip_760_matches_sequential() {
        for seed in [0u64, 1, 42, 2040984539113960933, 2598577000427963780, u64::MAX] {
            let mut a = Xoroshiro128pp::from_seed(seed);
            let mut b = a;
            for _ in 0..760 {
                a.next_float();
            }
            b.skip_760();
            assert_eq!(a, b, "skip_760 diverged for seed {seed}");
        }
    }

    #[test]
    fn test_verified_12_eye_chunks() {
        for (seed, cx, cz) in [
            (2040984539113960933i64, 85, 88),
            (2598577000427963780i64, 39, 85),
        ] {
            let dec = Xoroshiro128pp::decoration_seed(seed, cx, cz);
            let mut rng = Xoroshiro128pp::from_seed(dec.wrapping_add(40_019));
            rng.skip_760();
            let mut eyes = 0;
            for _ in 0..12 {
                if rng.next_float() > 0.9f32 {
                    eyes += 1;
                }
            }
            assert_eq!(eyes, 12, "Expected 12 eyes for seed {seed} chunk ({cx},{cz})");
        }
    }
}
