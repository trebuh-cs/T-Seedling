pub mod cubiomes;
pub mod gpu_hunter;
pub mod hunter;
pub mod rng;
pub mod scanner;
pub mod stronghold;

use serde::{Deserialize, Serialize};

/// Supported Minecraft dimensions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Dimension {
    #[default]
    Overworld,
    Nether,
    End,
}

impl Dimension {
    pub fn from_str_loose(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "nether" | "the_nether" | "-1" => Self::Nether,
            "end" | "the_end" | "1" | "+1" => Self::End,
            _ => Self::Overworld,
        }
    }

    pub fn cubiomes_dim(&self) -> i32 {
        match self {
            Self::Overworld => 0,
            Self::Nether => -1,
            Self::End => 1,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Overworld => "overworld",
            Self::Nether => "nether",
            Self::End => "end",
        }
    }
}

/// Supported Minecraft structures mapped directly to cubiomes `enum StructureType`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StructureKind {
    Village,
    RuinedPortal,
    DesertPyramid,
    JungleTemple,
    SwampHut,
    Igloo,
    Outpost,
    Mansion,
    Monument,
    AncientCity,
    TrailRuins,
    TrialChambers,
    Shipwreck,
    OceanRuin,
    Treasure,
    // Nether
    Fortress,
    Bastion,
    RuinedPortalNether,
    // End
    EndCity,
    EndGateway,
}

impl StructureKind {
    pub fn from_str_loose(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "village" => Some(Self::Village),
            "ruined_portal" => Some(Self::RuinedPortal),
            "desert_pyramid" | "desert_temple" => Some(Self::DesertPyramid),
            "jungle_temple" | "jungle_pyramid" => Some(Self::JungleTemple),
            "swamp_hut" | "witch_hut" => Some(Self::SwampHut),
            "igloo" => Some(Self::Igloo),
            "outpost" | "pillager_outpost" => Some(Self::Outpost),
            "mansion" | "woodland_mansion" => Some(Self::Mansion),
            "monument" | "ocean_monument" => Some(Self::Monument),
            "ancient_city" => Some(Self::AncientCity),
            "trail_ruins" => Some(Self::TrailRuins),
            "trial_chambers" => Some(Self::TrialChambers),
            "shipwreck" => Some(Self::Shipwreck),
            "ocean_ruin" => Some(Self::OceanRuin),
            "treasure" | "buried_treasure" => Some(Self::Treasure),
            "fortress" | "nether_fortress" => Some(Self::Fortress),
            "bastion" | "bastion_remnant" => Some(Self::Bastion),
            "ruined_portal_nether" | "ruined_portal_n" => Some(Self::RuinedPortalNether),
            "end_city" => Some(Self::EndCity),
            "end_gateway" => Some(Self::EndGateway),
            _ => None,
        }
    }

    /// Exact cubiomes `enum StructureType` integer.
    pub fn cubiomes_id(&self) -> i32 {
        match self {
            Self::DesertPyramid => 1,
            Self::JungleTemple => 2,
            Self::SwampHut => 3,
            Self::Igloo => 4,
            Self::Village => 5,
            Self::OceanRuin => 6,
            Self::Shipwreck => 7,
            Self::Monument => 8,
            Self::Mansion => 9,
            Self::Outpost => 10,
            Self::RuinedPortal => 11,
            Self::RuinedPortalNether => 12,
            Self::AncientCity => 13,
            Self::Treasure => 14,
            Self::Fortress => 18,
            Self::Bastion => 19,
            Self::EndCity => 20,
            Self::EndGateway => 21,
            Self::TrailRuins => 23,
            Self::TrialChambers => 24,
        }
    }

    pub fn dimension(&self) -> Dimension {
        match self {
            Self::Fortress | Self::Bastion | Self::RuinedPortalNether => Dimension::Nether,
            Self::EndCity | Self::EndGateway => Dimension::End,
            _ => Dimension::Overworld,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Village => "village",
            Self::RuinedPortal => "ruined_portal",
            Self::DesertPyramid => "desert_pyramid",
            Self::JungleTemple => "jungle_temple",
            Self::SwampHut => "swamp_hut",
            Self::Igloo => "igloo",
            Self::Outpost => "outpost",
            Self::Mansion => "mansion",
            Self::Monument => "monument",
            Self::AncientCity => "ancient_city",
            Self::TrailRuins => "trail_ruins",
            Self::TrialChambers => "trial_chambers",
            Self::Shipwreck => "shipwreck",
            Self::OceanRuin => "ocean_ruin",
            Self::Treasure => "treasure",
            Self::Fortress => "fortress",
            Self::Bastion => "bastion",
            Self::RuinedPortalNether => "ruined_portal_nether",
            Self::EndCity => "end_city",
            Self::EndGateway => "end_gateway",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Village => "Village",
            Self::RuinedPortal => "Ruined Portal",
            Self::DesertPyramid => "Desert Pyramid",
            Self::JungleTemple => "Jungle Temple",
            Self::SwampHut => "Swamp Hut",
            Self::Igloo => "Igloo",
            Self::Outpost => "Pillager Outpost",
            Self::Mansion => "Woodland Mansion",
            Self::Monument => "Ocean Monument",
            Self::AncientCity => "Ancient City",
            Self::TrailRuins => "Trail Ruins",
            Self::TrialChambers => "Trial Chambers",
            Self::Shipwreck => "Shipwreck",
            Self::OceanRuin => "Ocean Ruin",
            Self::Treasure => "Buried Treasure",
            Self::Fortress => "Nether Fortress",
            Self::Bastion => "Bastion Remnant",
            Self::RuinedPortalNether => "Ruined Portal (Nether)",
            Self::EndCity => "End City",
            Self::EndGateway => "End Gateway",
        }
    }
}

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

    pub fn min_world_y(&self) -> i32 {
        match self {
            Self::Mc1_16_1 => 0,
            _ => -64,
        }
    }

    pub fn supports_parallel_strongholds(&self) -> bool {
        matches!(
            self,
            Self::Mc1_21_4 | Self::Mc1_21_1 | Self::Mc1_20_6 | Self::Mc1_19_4
        )
    }

    pub fn uses_xoroshiro(&self) -> bool {
        !matches!(self, Self::Mc1_16_1)
    }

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
        assert_eq!(parse_seed("hello"), (99162322, true));
    }
}
