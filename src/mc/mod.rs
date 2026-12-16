pub mod cubiomes;
pub mod rng;
pub mod scanner;
pub mod stronghold;

use serde::{Deserialize, Serialize};

/// Supported Minecraft Java Edition versions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum McVersion {
    #[serde(rename = "1.21.4")]
    Mc1_21_4,
    #[serde(rename = "1.21.1")]
    Mc1_21_1,
    #[serde(rename = "1.20.6")]
    Mc1_20_6,
    #[serde(rename = "1.19.4")]
    Mc1_19_4,
    #[serde(rename = "1.19.2")]
    Mc1_19_2,
    #[serde(rename = "1.18.2")]
    Mc1_18_2,
    #[serde(rename = "1.16.1")]
    Mc1_16_1,
}

impl Default for McVersion {
    fn default() -> Self {
        Self::Mc1_21_4
    }
}

impl McVersion {
    pub fn from_str_loose(s: &str) -> Self {
        match s.trim() {
            "1.21" | "1.21.3" | "1.21.4" | "1.21.5" => Self::Mc1_21_4,
            "1.21.0" | "1.21.1" | "1.21.2" => Self::Mc1_21_1,
            "1.20" | "1.20.1" | "1.20.2" | "1.20.4" | "1.20.6" => Self::Mc1_20_6,
            "1.19" | "1.19.3" | "1.19.4" => Self::Mc1_19_4,
            "1.19.0" | "1.19.1" | "1.19.2" => Self::Mc1_19_2,
            "1.18" | "1.18.1" | "1.18.2" => Self::Mc1_18_2,
            "1.16" | "1.16.1" | "1.16.5" => Self::Mc1_16_1,
            _ => Self::Mc1_21_4,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Mc1_21_4 => "1.21.4",
            Self::Mc1_21_1 => "1.21.1",
            Self::Mc1_20_6 => "1.20.6",
            Self::Mc1_19_4 => "1.19.4",
            Self::Mc1_19_2 => "1.19.2",
            Self::Mc1_18_2 => "1.18.2",
            Self::Mc1_16_1 => "1.16.1",
        }
    }

    /// Cubiomes `MCVersion` enum ID (resolved via `str2mc` inside bridge).
    pub fn cubiomes_str(&self) -> &'static str {
        match self {
            Self::Mc1_21_4 => "1.21.3",
            Self::Mc1_21_1 => "1.21.1",
            Self::Mc1_20_6 => "1.20",
            Self::Mc1_19_4 => "1.19.4",
            Self::Mc1_19_2 => "1.19.2",
            Self::Mc1_18_2 => "1.18",
            Self::Mc1_16_1 => "1.16.1",
        }
    }

    /// World minimum Y for `moveBelowSeaLevel` stronghold vertical placement.
    pub fn min_world_y(&self) -> i32 {
        match self {
            Self::Mc1_16_1 => 0,
            _ => -64,
        }
    }

    /// Whether chunk decoration & stronghold biome snapping use MC 1.19.3+ independent RNG.
    pub fn supports_parallel_strongholds(&self) -> bool {
        matches!(
            self,
            Self::Mc1_21_4 | Self::Mc1_21_1 | Self::Mc1_20_6 | Self::Mc1_19_4
        )
    }

    /// Whether chunk decoration uses Xoroshiro128++ at all (1.18+).
    pub fn uses_xoroshiro(&self) -> bool {
        !matches!(self, Self::Mc1_16_1)
    }

    /// Feature salt added to decoration seed for stronghold placement.
    /// In 1.19.3–1.21.4+, stronghold is step 4 (SURFACE_STRUCTURES), index 19 -> 40019.
    /// In 1.18–1.19.2, stronghold was step 4 / index 0 (STRONGHOLDS) -> 50000 or 40000.
    pub fn stronghold_feature_salt(&self) -> u64 {
        match self {
            Self::Mc1_21_4 | Self::Mc1_21_1 | Self::Mc1_20_6 | Self::Mc1_19_4 => 40_019,
            Self::Mc1_19_2 => 40_019,
            Self::Mc1_18_2 => 50_000,
            Self::Mc1_16_1 => 50_000,
        }
    }
}

/// Parses a Minecraft Java Edition seed input (numeric 64-bit integer or text string).
/// Non-numeric strings are hashed with exact Java `String.hashCode()` (UTF-16 code units).
pub fn parse_seed(input: &str) -> (i64, bool) {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return (0, false);
    }
    if let Ok(num) = trimmed.parse::<i64>() {
        return (num, false);
    }
    let mut hash: i32 = 0;
    for unit in trimmed.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(unit as i32);
    }
    (hash as i64, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_seed_numeric_and_text() {
        assert_eq!(parse_seed("2040984539113960933"), (2040984539113960933, false));
        assert_eq!(parse_seed("-1234567890123456789"), (-1234567890123456789, false));
        // Classic Java String.hashCode() check: "gargamel" -> -1600279329? Wait: let's check "hello" = 99162322
        assert_eq!(parse_seed("hello"), (99162322, true));
    }
}
