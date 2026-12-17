use serde::Serialize;

use crate::mc::rng::{JavaRandom, Xoroshiro128pp};
use crate::mc::McVersion;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Direction {
    North = 0,
    South = 1,
    West = 2,
    East = 3,
}

impl Direction {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::North => "North",
            Self::South => "South",
            Self::West => "West",
            Self::East => "East",
        }
    }
}

const HORIZONTAL: [Direction; 4] = [
    Direction::North,
    Direction::East,
    Direction::South,
    Direction::West,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
#[repr(u8)]
pub enum PieceType {
    Straight = 0,
    PrisonHall = 1,
    LeftTurn = 2,
    RightTurn = 3,
    RoomCrossing = 4,
    StraightStairsDown = 5,
    StairsDown = 6,
    FiveCrossing = 7,
    ChestCorridor = 8,
    Library = 9,
    PortalRoom = 10,
    FillerCorridor = 11,
    None = 12,
}

impl PieceType {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Straight => "Corridor",
            Self::PrisonHall => "Prison Hall",
            Self::LeftTurn => "Left Turn",
            Self::RightTurn => "Right Turn",
            Self::RoomCrossing => "Room Crossing",
            Self::StraightStairsDown => "Straight Stairs",
            Self::StairsDown => "Spiral Staircase",
            Self::FiveCrossing => "Five-Way Crossing",
            Self::ChestCorridor => "Chest Corridor",
            Self::Library => "Library",
            Self::PortalRoom => "End Portal Room",
            Self::FillerCorridor => "Filler Corridor",
            Self::None => "Unknown",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct BoundingBox {
    pub min_x: i32,
    pub min_y: i32,
    pub min_z: i32,
    pub max_x: i32,
    pub max_y: i32,
    pub max_z: i32,
}

impl BoundingBox {
    #[inline]
    pub const fn new(
        min_x: i32,
        min_y: i32,
        min_z: i32,
        max_x: i32,
        max_y: i32,
        max_z: i32,
    ) -> Self {
        Self {
            min_x,
            min_y,
            min_z,
            max_x,
            max_y,
            max_z,
        }
    }

    #[inline]
    pub fn intersects(&self, o: &Self) -> bool {
        self.max_x >= o.min_x
            && self.min_x <= o.max_x
            && self.max_z >= o.min_z
            && self.min_z <= o.max_z
            && self.max_y >= o.min_y
            && self.min_y <= o.max_y
    }

    #[inline]
    pub fn intersects_xz(&self, min_x: i32, min_z: i32, max_x: i32, max_z: i32) -> bool {
        self.max_x >= min_x && self.min_x <= max_x && self.max_z >= min_z && self.min_z <= max_z
    }

    #[inline]
    pub fn orient_box(
        x: i32,
        y: i32,
        z: i32,
        offset_w: i32,
        offset_h: i32,
        offset_d: i32,
        width: i32,
        height: i32,
        depth: i32,
        dir: Direction,
    ) -> Self {
        match dir {
            Direction::North => Self::new(
                x + offset_w,
                y + offset_h,
                z - depth + 1 + offset_d,
                x + width - 1 + offset_w,
                y + height - 1 + offset_h,
                z + offset_d,
            ),
            Direction::South => Self::new(
                x + offset_w,
                y + offset_h,
                z + offset_d,
                x + width - 1 + offset_w,
                y + height - 1 + offset_h,
                z + depth - 1 + offset_d,
            ),
            Direction::West => Self::new(
                x - depth + 1 + offset_d,
                y + offset_h,
                z + offset_w,
                x + offset_d,
                y + height - 1 + offset_h,
                z + width - 1 + offset_w,
            ),
            Direction::East => Self::new(
                x + offset_d,
                y + offset_h,
                z + offset_w,
                x + depth - 1 + offset_d,
                y + height - 1 + offset_h,
                z + width - 1 + offset_w,
            ),
        }
    }

    #[inline]
    pub fn make_piece_box(
        x: i32,
        y: i32,
        z: i32,
        dir: Direction,
        width: i32,
        height: i32,
        depth: i32,
    ) -> Self {
        match dir {
            Direction::North | Direction::South => {
                Self::new(x, y, z, x + width - 1, y + height - 1, z + depth - 1)
            }
            Direction::West | Direction::East => {
                Self::new(x, y, z, x + depth - 1, y + height - 1, z + width - 1)
            }
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Piece {
    pub piece_type: PieceType,
    pub depth: i32,
    pub bb: BoundingBox,
    pub orientation: Direction,
    pub extra: i32,
    pub parent_idx: Option<usize>,
}

impl Default for Piece {
    fn default() -> Self {
        Self {
            piece_type: PieceType::None,
            depth: 0,
            bb: BoundingBox::default(),
            orientation: Direction::North,
            extra: 0,
            parent_idx: None,
        }
    }
}

impl Piece {
    #[inline]
    pub fn world_x(&self, offset_w: i32, offset_d: i32) -> i32 {
        match self.orientation {
            Direction::North | Direction::South => self.bb.min_x + offset_w,
            Direction::West => self.bb.max_x - offset_d,
            Direction::East => self.bb.min_x + offset_d,
        }
    }

    #[inline]
    pub fn world_y(&self, offset_h: i32) -> i32 {
        self.bb.min_y + offset_h
    }

    #[inline]
    pub fn world_z(&self, offset_w: i32, offset_d: i32) -> i32 {
        match self.orientation {
            Direction::North => self.bb.max_z - offset_d,
            Direction::South => self.bb.min_z + offset_d,
            Direction::West | Direction::East => self.bb.min_z + offset_w,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct PieceWeight {
    weight: i32,
    max_place_count: i32,
    min_depth: i32,
}

const PIECE_WEIGHTS: [PieceWeight; 11] = [
    PieceWeight { weight: 40, max_place_count: 0, min_depth: 0 }, // Straight
    PieceWeight { weight: 5, max_place_count: 5, min_depth: 0 },  // PrisonHall
    PieceWeight { weight: 20, max_place_count: 0, min_depth: 0 }, // LeftTurn
    PieceWeight { weight: 20, max_place_count: 0, min_depth: 0 }, // RightTurn
    PieceWeight { weight: 10, max_place_count: 6, min_depth: 0 }, // RoomCrossing
    PieceWeight { weight: 5, max_place_count: 5, min_depth: 0 },  // StraightStairsDown
    PieceWeight { weight: 5, max_place_count: 5, min_depth: 0 },  // StairsDown
    PieceWeight { weight: 5, max_place_count: 4, min_depth: 0 },  // FiveCrossing
    PieceWeight { weight: 5, max_place_count: 4, min_depth: 0 },  // ChestCorridor
    PieceWeight { weight: 10, max_place_count: 2, min_depth: 5 }, // Library
    PieceWeight { weight: 20, max_place_count: 1, min_depth: 6 }, // PortalRoom
];

#[derive(Debug, Clone, Copy)]
struct PiecePlaceCount {
    piece_type: PieceType,
    place_count: i32,
}

const DEFAULT_COUNTS: [PiecePlaceCount; 11] = [
    PiecePlaceCount { piece_type: PieceType::Straight, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::PrisonHall, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::LeftTurn, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::RightTurn, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::RoomCrossing, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::StraightStairsDown, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::StairsDown, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::FiveCrossing, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::ChestCorridor, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::Library, place_count: 0 },
    PiecePlaceCount { piece_type: PieceType::PortalRoom, place_count: 0 },
];

/// Local `(x, z)` offsets of the 12 End Portal Frame blocks inside `PortalRoom` (all at `local_y = 3`).
/// Order matches vanilla `StrongholdPieces.PortalRoom.postProcess`: `hasEye[0..12]`.
pub const FRAME_LOCAL_COORDS: [(i32, i32); 12] = [
    (4, 8),  (5, 8),  (6, 8),  // 0..2: Entrance side (facing South)
    (4, 12), (5, 12), (6, 12), // 3..5: Far side (facing North)
    (3, 9),  (3, 10), (3, 11), // 6..8: Left side (facing East)
    (7, 9),  (7, 10), (7, 11), // 9..11: Right side (facing West)
];

/// Full stronghold room blueprint for the interactive 2D/3D Floorplan Viewer.
#[derive(Debug, Clone, Serialize)]
pub struct BlueprintChest {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub kind: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct BlueprintPiece {
    pub index: usize,
    pub piece_type: PieceType,
    pub label: &'static str,
    pub bb: BoundingBox,
    pub orientation: &'static str,
    pub depth: i32,
    pub parent_index: Option<usize>,
    pub is_start: bool,
    pub is_portal_room: bool,
    pub on_portal_path: bool,
    pub chests: Vec<BlueprintChest>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StrongholdBlueprint {
    pub seed: String,
    pub mc_version: String,
    pub start_chunk_x: i32,
    pub start_chunk_z: i32,
    pub start_x: i32,
    pub start_y: i32,
    pub start_z: i32,
    pub portal_x: i32,
    pub portal_y: i32,
    pub portal_z: i32,
    pub eye_count: u8,
    pub eye_mask: u16,
    pub pre_lit: bool,
    pub exact_guaranteed: bool,
    pub bounds: BoundingBox,
    pub total_pieces: usize,
    pub total_libraries: usize,
    pub total_chests: usize,
    pub path_indices: Vec<usize>,
    pub pieces: Vec<BlueprintPiece>,
}

/// Solved End Portal details for a single Stronghold.
#[derive(Debug, Clone)]
pub struct SolvedPortal {
    pub portal_x: i32,
    pub portal_y: i32,
    pub portal_z: i32,
    pub portal_chunk_x: i32,
    pub portal_chunk_z: i32,
    pub orientation: Direction,
    pub eye_count: u8,
    pub eye_mask: u16,
    pub pre_lit: bool,
    pub chunks_spanned: u8,
    pub exact_guaranteed: bool,
    pub piece_count: u16,
}

const MAX_PIECES: usize = 1024;

/// Reusable heap-backed vanilla `StrongholdPieces` generator (tiny stack footprint, zero reallocs when reused!).
pub struct StrongholdGenerator {
    counts: [PiecePlaceCount; 11],
    counts_len: usize,
    imposed_piece: PieceType,
    total_weight: i32,
    previous_piece: PieceType,
    pub pieces: Vec<Piece>,
    pending: Vec<usize>,
    start_x: i32,
    start_z: i32,
    pub portal_room_idx: Option<usize>,
    generation_stopped: bool,
    current_parent: Option<usize>,
}

impl StrongholdGenerator {
    pub fn new() -> Self {
        Self {
            counts: DEFAULT_COUNTS,
            counts_len: 11,
            imposed_piece: PieceType::None,
            total_weight: 145,
            previous_piece: PieceType::None,
            pieces: Vec::with_capacity(256),
            pending: Vec::with_capacity(256),
            start_x: 0,
            start_z: 0,
            portal_room_idx: None,
            generation_stopped: false,
            current_parent: None,
        }
    }

    fn reset(&mut self) {
        self.counts = DEFAULT_COUNTS;
        self.counts_len = 11;
        self.imposed_piece = PieceType::None;
        self.total_weight = 145;
        self.previous_piece = PieceType::None;
        self.pieces.clear();
        self.pending.clear();
        self.portal_room_idx = None;
        self.generation_stopped = false;
        self.current_parent = None;
    }

    /// Generates the complete vanilla stronghold layout and returns the attempt count.
    /// If `stop_at_portal` is true, stops adding new pieces once the PortalRoom is placed
    /// (ultra-fast mode for batch scanning — pieces after PortalRoom cannot affect its RNG).
    pub fn generate(
        &mut self,
        world_seed: i64,
        chunk_x: i32,
        chunk_z: i32,
        mc: McVersion,
        stop_at_portal: bool,
    ) -> u16 {
        let mut attempt: i64 = 0;
        let mut rng = JavaRandom::new(0);

        loop {
            self.reset();
            rng.set_large_feature_seed(world_seed.wrapping_add(attempt), chunk_x, chunk_z);
            attempt += 1;

            let x = (chunk_x << 4) + 2;
            let z = (chunk_z << 4) + 2;
            self.start_x = x;
            self.start_z = z;

            let dir = HORIZONTAL[rng.next_int_bounded(4) as usize];
            let bb = BoundingBox::make_piece_box(x, 64, z, dir, 5, 11, 5);
            let start_piece = Piece {
                piece_type: PieceType::StairsDown,
                depth: 0,
                bb,
                orientation: dir,
                extra: 1, // isSource = true
                parent_idx: None,
            };
            self.pieces.push(start_piece);

            self.current_parent = Some(0);
            self.add_children(start_piece, &mut rng, stop_at_portal);

            while !self.pending.is_empty() && !(stop_at_portal && self.portal_room_idx.is_some()) {
                let idx = rng.next_int_bounded(self.pending.len() as i32) as usize;
                let piece_idx = self.pending.remove(idx);
                let piece = self.pieces[piece_idx];
                self.current_parent = Some(piece_idx);
                self.add_children(piece, &mut rng, stop_at_portal);
            }

            if self.portal_room_idx.is_some() || attempt >= 1000 {
                break;
            }
        }

        // Apply vanilla moveBelowSeaLevel(63, minY, rng, 10) using the exact RNG state right after pending queue empties
        if !stop_at_portal && !self.pieces.is_empty() {
            let mut min_y = i32::MAX;
            let mut max_y = i32::MIN;
            for p in &self.pieces {
                min_y = min_y.min(p.bb.min_y);
                max_y = max_y.max(p.bb.max_y);
            }
            let y_span = max_y - min_y + 1;
            let sea_minus_10 = 53;
            let min_world_y = mc.min_world_y();
            let j = if min_world_y < 0 {
                let min_target = min_world_y + y_span + 1;
                if min_target < sea_minus_10 {
                    min_target + rng.next_int_bounded(sea_minus_10 - min_target)
                } else {
                    min_target
                }
            } else {
                let mut target = y_span + 1;
                if target < sea_minus_10 {
                    target += rng.next_int_bounded(sea_minus_10 - target);
                }
                target
            };
            let dy = j - max_y;
            for p in &mut self.pieces {
                p.bb.min_y += dy;
                p.bb.max_y += dy;
            }
        }

        attempt as u16
    }

    fn update_piece_weight(&mut self) {
        for i in 0..self.counts_len {
            let c = self.counts[i];
            let w = PIECE_WEIGHTS[c.piece_type as usize];
            if w.max_place_count > 0 && c.place_count < w.max_place_count {
                return;
            }
        }
        self.generation_stopped = true;
    }

    #[inline]
    fn create_piece_bb(
        piece_type: PieceType,
        x: i32,
        y: i32,
        z: i32,
        dir: Direction,
    ) -> BoundingBox {
        match piece_type {
            PieceType::Straight => BoundingBox::orient_box(x, y, z, -1, -1, 0, 5, 5, 7, dir),
            PieceType::PrisonHall => BoundingBox::orient_box(x, y, z, -1, -1, 0, 9, 5, 11, dir),
            PieceType::LeftTurn | PieceType::RightTurn => {
                BoundingBox::orient_box(x, y, z, -1, -1, 0, 5, 5, 5, dir)
            }
            PieceType::RoomCrossing => BoundingBox::orient_box(x, y, z, -4, -1, 0, 11, 7, 11, dir),
            PieceType::StraightStairsDown => {
                BoundingBox::orient_box(x, y, z, -1, -7, 0, 5, 11, 8, dir)
            }
            PieceType::StairsDown => BoundingBox::orient_box(x, y, z, -1, -7, 0, 5, 11, 5, dir),
            PieceType::FiveCrossing => BoundingBox::orient_box(x, y, z, -4, -3, 0, 10, 9, 11, dir),
            PieceType::ChestCorridor => BoundingBox::orient_box(x, y, z, -1, -1, 0, 5, 5, 7, dir),
            PieceType::Library => BoundingBox::orient_box(x, y, z, -4, -1, 0, 14, 11, 15, dir),
            PieceType::PortalRoom => BoundingBox::orient_box(x, y, z, -4, -1, 0, 11, 8, 16, dir),
            _ => BoundingBox::default(),
        }
    }

    fn create_piece(
        &mut self,
        piece_type: PieceType,
        rng: &mut JavaRandom,
        dir: Direction,
        depth: i32,
        bb: BoundingBox,
        stop_at_portal: bool,
    ) -> Piece {
        let extra = match piece_type {
            PieceType::Straight => {
                let _door = rng.next_int_bounded(5);
                let mut data = 0;
                if rng.next_int_bounded(2) == 0 {
                    data |= 1;
                }
                if rng.next_int_bounded(2) == 0 {
                    data |= 2;
                }
                data
            }
            PieceType::PrisonHall
            | PieceType::LeftTurn
            | PieceType::RightTurn
            | PieceType::StraightStairsDown
            | PieceType::StairsDown
            | PieceType::ChestCorridor => {
                let _door = rng.next_int_bounded(5);
                0
            }
            PieceType::Library => {
                let _door = rng.next_int_bounded(5);
                // Store is_tall in extra
                if (bb.max_y - bb.min_y + 1) > 6 { 1 } else { 0 }
            }
            PieceType::RoomCrossing => {
                let _door = rng.next_int_bounded(5);
                // Store room type (0..5); type 2 has a chest!
                rng.next_int_bounded(5)
            }
            PieceType::FiveCrossing => {
                let _door = rng.next_int_bounded(5);
                let mut data = 0;
                if rng.next_boolean() { data |= 1; }
                if rng.next_boolean() { data |= 2; }
                if rng.next_boolean() { data |= 4; }
                if rng.next_int_bounded(3) > 0 { data |= 8; }
                data
            }
            PieceType::PortalRoom => {
                self.portal_room_idx = Some(self.pieces.len());
                if stop_at_portal {
                    self.generation_stopped = true;
                }
                0
            }
            _ => 0,
        };

        Piece {
            piece_type,
            depth,
            bb,
            orientation: dir,
            extra,
            parent_idx: self.current_parent,
        }
    }

    #[inline]
    fn add_piece(&mut self, piece: Piece) {
        if self.pieces.len() >= MAX_PIECES {
            return;
        }
        self.pending.push(self.pieces.len());
        self.pieces.push(piece);
    }

    #[inline]
    fn is_ok_box(bb: &BoundingBox) -> bool {
        bb.min_y > 10
    }

    #[inline]
    fn find_collision(&self, bb: &BoundingBox) -> Option<usize> {
        for (i, p) in self.pieces.iter().enumerate() {
            if p.bb.intersects(bb) {
                return Some(i);
            }
        }
        None
    }

    fn find_and_create_piece(
        &mut self,
        piece_type: PieceType,
        rng: &mut JavaRandom,
        x: i32,
        y: i32,
        z: i32,
        dir: Direction,
        depth: i32,
        stop_at_portal: bool,
    ) -> bool {
        let mut bb = Self::create_piece_bb(piece_type, x, y, z, dir);
        if !Self::is_ok_box(&bb) || self.find_collision(&bb).is_some() {
            if piece_type == PieceType::Library {
                bb = BoundingBox::orient_box(x, y, z, -4, -1, 0, 14, 6, 15, dir);
                if !Self::is_ok_box(&bb) || self.find_collision(&bb).is_some() {
                    return false;
                }
            } else {
                return false;
            }
        }
        let piece = self.create_piece(piece_type, rng, dir, depth, bb, stop_at_portal);
        self.add_piece(piece);
        true
    }

    fn generate_piece_from_small_door(
        &mut self,
        rng: &mut JavaRandom,
        x: i32,
        y: i32,
        z: i32,
        dir: Direction,
        depth: i32,
        stop_at_portal: bool,
    ) {
        if self.generation_stopped {
            return;
        }

        if self.imposed_piece != PieceType::None {
            let imp = self.imposed_piece;
            self.imposed_piece = PieceType::None;
            if self.find_and_create_piece(imp, rng, x, y, z, dir, depth, stop_at_portal) {
                return;
            }
        }

        for _attempt in 0..5 {
            if self.total_weight <= 0 {
                break;
            }
            let mut selected = rng.next_int_bounded(self.total_weight);
            for i in 0..self.counts_len {
                let ptype = self.counts[i].piece_type;
                let w = PIECE_WEIGHTS[ptype as usize];
                selected -= w.weight;
                if selected >= 0 {
                    continue;
                }

                let valid = w.max_place_count == 0 || self.counts[i].place_count < w.max_place_count;
                let can_place = valid && depth >= w.min_depth;
                if !can_place || ptype == self.previous_piece {
                    break;
                }

                if !self.find_and_create_piece(ptype, rng, x, y, z, dir, depth, stop_at_portal) {
                    continue;
                }

                self.counts[i].place_count += 1;
                self.previous_piece = ptype;
                let still_valid =
                    w.max_place_count == 0 || self.counts[i].place_count < w.max_place_count;
                if !still_valid {
                    self.total_weight -= w.weight;
                    self.counts_len -= 1;
                    for j in i..self.counts_len {
                        self.counts[j] = self.counts[j + 1];
                    }
                    self.update_piece_weight();
                }
                return;
            }
        }

        // Filler corridor fallback
        let bb = BoundingBox::orient_box(x, y, z, -1, -1, 0, 5, 5, 4, dir);
        let Some(colliding_idx) = self.find_collision(&bb) else {
            return;
        };
        let colliding_bb = self.pieces[colliding_idx].bb;
        if colliding_bb.min_y == bb.min_y {
            for len in (1..=2).rev() {
                let test_bb = BoundingBox::orient_box(x, y, z, -1, -1, 0, 5, 5, len, dir);
                if colliding_bb.intersects(&test_bb) {
                    continue;
                }
                let final_bb = BoundingBox::orient_box(x, y, z, -1, -1, 0, 5, 5, len + 1, dir);
                if final_bb.min_y > 1 {
                    self.add_piece(Piece {
                        piece_type: PieceType::FillerCorridor,
                        depth,
                        bb: final_bb,
                        orientation: dir,
                        extra: 0,
                        parent_idx: self.current_parent,
                    });
                }
                return;
            }
        }
    }

    #[inline]
    fn generate_and_add(
        &mut self,
        rng: &mut JavaRandom,
        x: i32,
        y: i32,
        z: i32,
        dir: Direction,
        depth: i32,
        stop_at_portal: bool,
    ) {
        if depth > 50 {
            return;
        }
        if (x - self.start_x).abs() > 112 || (z - self.start_z).abs() > 112 {
            return;
        }
        self.generate_piece_from_small_door(rng, x, y, z, dir, depth + 1, stop_at_portal);
    }

    #[inline]
    fn child_forward(
        &mut self,
        piece: Piece,
        rng: &mut JavaRandom,
        n: i32,
        n2: i32,
        stop_at_portal: bool,
    ) {
        let dir = piece.orientation;
        let (x, y, z) = match dir {
            Direction::North => (piece.bb.min_x + n, piece.bb.min_y + n2, piece.bb.min_z - 1),
            Direction::South => (piece.bb.min_x + n, piece.bb.min_y + n2, piece.bb.max_z + 1),
            Direction::West => (piece.bb.min_x - 1, piece.bb.min_y + n2, piece.bb.min_z + n),
            Direction::East => (piece.bb.max_x + 1, piece.bb.min_y + n2, piece.bb.min_z + n),
        };
        self.generate_and_add(rng, x, y, z, dir, piece.depth, stop_at_portal);
    }

    #[inline]
    fn child_left(
        &mut self,
        piece: Piece,
        rng: &mut JavaRandom,
        n: i32,
        n2: i32,
        stop_at_portal: bool,
    ) {
        let (x, y, z, dir) = match piece.orientation {
            Direction::North | Direction::South => (
                piece.bb.min_x - 1,
                piece.bb.min_y + n,
                piece.bb.min_z + n2,
                Direction::West,
            ),
            Direction::West | Direction::East => (
                piece.bb.min_x + n2,
                piece.bb.min_y + n,
                piece.bb.min_z - 1,
                Direction::North,
            ),
        };
        self.generate_and_add(rng, x, y, z, dir, piece.depth, stop_at_portal);
    }

    #[inline]
    fn child_right(
        &mut self,
        piece: Piece,
        rng: &mut JavaRandom,
        n: i32,
        n2: i32,
        stop_at_portal: bool,
    ) {
        let (x, y, z, dir) = match piece.orientation {
            Direction::North | Direction::South => (
                piece.bb.max_x + 1,
                piece.bb.min_y + n,
                piece.bb.min_z + n2,
                Direction::East,
            ),
            Direction::West | Direction::East => (
                piece.bb.min_x + n2,
                piece.bb.min_y + n,
                piece.bb.max_z + 1,
                Direction::South,
            ),
        };
        self.generate_and_add(rng, x, y, z, dir, piece.depth, stop_at_portal);
    }

    fn add_children(&mut self, piece: Piece, rng: &mut JavaRandom, stop_at_portal: bool) {
        match piece.piece_type {
            PieceType::Straight => {
                self.child_forward(piece, rng, 1, 1, stop_at_portal);
                if (piece.extra & 1) != 0 {
                    self.child_left(piece, rng, 1, 2, stop_at_portal);
                }
                if (piece.extra & 2) != 0 {
                    self.child_right(piece, rng, 1, 2, stop_at_portal);
                }
            }
            PieceType::PrisonHall
            | PieceType::StraightStairsDown
            | PieceType::ChestCorridor => {
                self.child_forward(piece, rng, 1, 1, stop_at_portal);
            }
            PieceType::LeftTurn => {
                if matches!(piece.orientation, Direction::North | Direction::East) {
                    self.child_left(piece, rng, 1, 1, stop_at_portal);
                } else {
                    self.child_right(piece, rng, 1, 1, stop_at_portal);
                }
            }
            PieceType::RightTurn => {
                if matches!(piece.orientation, Direction::North | Direction::East) {
                    self.child_right(piece, rng, 1, 1, stop_at_portal);
                } else {
                    self.child_left(piece, rng, 1, 1, stop_at_portal);
                }
            }
            PieceType::RoomCrossing => {
                self.child_forward(piece, rng, 4, 1, stop_at_portal);
                self.child_left(piece, rng, 1, 4, stop_at_portal);
                self.child_right(piece, rng, 1, 4, stop_at_portal);
            }
            PieceType::StairsDown => {
                if piece.extra != 0 {
                    self.imposed_piece = PieceType::FiveCrossing;
                }
                self.child_forward(piece, rng, 1, 1, stop_at_portal);
            }
            PieceType::FiveCrossing => {
                let (mut n, mut n2) = (3, 5);
                if matches!(piece.orientation, Direction::West | Direction::North) {
                    n = 8 - n;
                    n2 = 8 - n2;
                }
                self.child_forward(piece, rng, 5, 1, stop_at_portal);
                if (piece.extra & 1) != 0 {
                    self.child_left(piece, rng, n, 1, stop_at_portal);
                }
                if (piece.extra & 2) != 0 {
                    self.child_left(piece, rng, n2, 7, stop_at_portal);
                }
                if (piece.extra & 4) != 0 {
                    self.child_right(piece, rng, n, 1, stop_at_portal);
                }
                if (piece.extra & 8) != 0 {
                    self.child_right(piece, rng, n2, 7, stop_at_portal);
                }
            }
            PieceType::Library | PieceType::PortalRoom | PieceType::FillerCorridor | PieceType::None => {}
        }
    }

    /// Solves the exact Portal Room coordinates, orientation, and Eye of Ender mask for the
    /// currently generated stronghold.
    pub fn solve_portal(&self, world_seed: i64, mc: McVersion) -> Option<SolvedPortal> {
        let portal_idx = self.portal_room_idx?;
        let pr = self.pieces[portal_idx];

        let portal_x = pr.world_x(5, 10);
        let portal_y = pr.world_y(3);
        let portal_z = pr.world_z(5, 10);
        let portal_chunk_x = portal_x >> 4;
        let portal_chunk_z = portal_z >> 4;

        // Collect unique chunks covering the 12 End Portal Frame blocks (and 3x3 interior).
        // A 5x5 block footprint can span at most 4 chunks (2x2).
        let mut frame_chunks = [(0i32, 0i32); 12];
        let mut unique_chunks = [(0i32, 0i32); 4];
        let mut unique_len = 0usize;

        for (i, &(lx, lz)) in FRAME_LOCAL_COORDS.iter().enumerate() {
            let wx = pr.world_x(lx, lz);
            let wz = pr.world_z(lx, lz);
            let cx = wx >> 4;
            let cz = wz >> 4;
            frame_chunks[i] = (cx, cz);
            if !unique_chunks[..unique_len].contains(&(cx, cz)) {
                unique_chunks[unique_len] = (cx, cz);
                unique_len += 1;
            }
        }

        // Roll the 12 eyes for each unique chunk intersecting the portal frames
        let mut chunk_masks = [0u16; 4];
        let mut all_clean = true;

        for ci in 0..unique_len {
            let (cx, cz) = unique_chunks[ci];
            let c_min_x = cx << 4;
            let c_min_z = cz << 4;
            let c_max_x = c_min_x + 15;
            let c_max_z = c_min_z + 15;

            // Check if any piece BEFORE PortalRoom overlaps this chunk in XZ
            let mut has_prior_overlap = false;
            for i in 0..portal_idx {
                if self.pieces[i].bb.intersects_xz(c_min_x, c_min_z, c_max_x, c_max_z) {
                    has_prior_overlap = true;
                    break;
                }
            }

            if has_prior_overlap {
                all_clean = false;
            }

            let prior_rng_calls = if has_prior_overlap {
                self.estimate_prior_rng_calls(portal_idx, c_min_x, c_min_z, c_max_x, c_max_z)
            } else {
                0
            };

            chunk_masks[ci] = roll_portal_chunk_eyes(world_seed, cx, cz, mc, prior_rng_calls);
        }

        // Assemble final per-frame eye mask: each frame i reads bit i from its own chunk!
        let mut final_mask = 0u16;
        for i in 0..12 {
            let (cx, cz) = frame_chunks[i];
            let ci = unique_chunks[..unique_len]
                .iter()
                .position(|&c| c == (cx, cz))
                .unwrap_or(0);
            if (chunk_masks[ci] & (1u16 << i)) != 0 {
                final_mask |= 1u16 << i;
            }
        }

        // Check if any chunk overlapping the 3x3 portal interior rolled all 12 eyes (vanilla pre-lit condition)
        let mut pre_lit = false;
        for lx in 4..=6 {
            for lz in 9..=11 {
                let cx = pr.world_x(lx, lz) >> 4;
                let cz = pr.world_z(lx, lz) >> 4;
                if let Some(ci) = unique_chunks[..unique_len].iter().position(|&c| c == (cx, cz)) {
                    if chunk_masks[ci] == 0x0FFF {
                        pre_lit = true;
                    }
                }
            }
        }

        Some(SolvedPortal {
            portal_x,
            portal_y,
            portal_z,
            portal_chunk_x,
            portal_chunk_z,
            orientation: pr.orientation,
            eye_count: final_mask.count_ones() as u8,
            eye_mask: final_mask,
            pre_lit,
            chunks_spanned: unique_len as u8,
            exact_guaranteed: all_clean,
            piece_count: self.pieces.len() as u16,
        })
    }

    /// Builds a full interactive room-by-room Stronghold Blueprint including shortest path
    /// from the starter staircase (`pieces[0]`) to the End Portal Room and all chest locations.
    pub fn build_blueprint(
        &self,
        world_seed: i64,
        start_chunk_x: i32,
        start_chunk_z: i32,
        mc: McVersion,
    ) -> Option<StrongholdBlueprint> {
        let portal_idx = self.portal_room_idx?;
        let solved = self.solve_portal(world_seed, mc)?;
        if self.pieces.is_empty() {
            return None;
        }

        // Trace exact tree path from PortalRoom back to Starter Staircase (index 0)
        let mut path_indices = Vec::new();
        let mut cursor = Some(portal_idx);
        let mut guard = 0;
        while let Some(idx) = cursor {
            path_indices.push(idx);
            if idx == 0 || guard > MAX_PIECES {
                break;
            }
            cursor = self.pieces[idx].parent_idx;
            guard += 1;
        }
        path_indices.reverse();

        let mut on_path = vec![false; self.pieces.len()];
        for &idx in &path_indices {
            if idx < on_path.len() {
                on_path[idx] = true;
            }
        }

        let mut bounds = self.pieces[0].bb;
        let mut total_libraries = 0usize;
        let mut total_chests = 0usize;
        let mut out_pieces = Vec::with_capacity(self.pieces.len());

        for (i, p) in self.pieces.iter().enumerate() {
            bounds.min_x = bounds.min_x.min(p.bb.min_x);
            bounds.min_y = bounds.min_y.min(p.bb.min_y);
            bounds.min_z = bounds.min_z.min(p.bb.min_z);
            bounds.max_x = bounds.max_x.max(p.bb.max_x);
            bounds.max_y = bounds.max_y.max(p.bb.max_y);
            bounds.max_z = bounds.max_z.max(p.bb.max_z);

            let mut chests = Vec::new();
            match p.piece_type {
                PieceType::ChestCorridor => {
                    chests.push(BlueprintChest {
                        x: p.world_x(3, 3),
                        y: p.world_y(2),
                        z: p.world_z(3, 3),
                        kind: "Corridor Chest",
                    });
                }
                PieceType::RoomCrossing if p.extra == 2 => {
                    chests.push(BlueprintChest {
                        x: p.world_x(3, 8),
                        y: p.world_y(4),
                        z: p.world_z(3, 8),
                        kind: "Storeroom Chest",
                    });
                }
                PieceType::Library => {
                    total_libraries += 1;
                    chests.push(BlueprintChest {
                        x: p.world_x(3, 5),
                        y: p.world_y(3),
                        z: p.world_z(3, 5),
                        kind: "Library Chest",
                    });
                    if p.extra != 0 {
                        chests.push(BlueprintChest {
                            x: p.world_x(12, 1),
                            y: p.world_y(8),
                            z: p.world_z(12, 1),
                            kind: "Upper Library Chest",
                        });
                    }
                }
                _ => {}
            }
            total_chests += chests.len();

            out_pieces.push(BlueprintPiece {
                index: i,
                piece_type: p.piece_type,
                label: if i == 0 {
                    "Starter Staircase"
                } else if p.piece_type == PieceType::Library && p.extra != 0 {
                    "Grand Library (2-Floor)"
                } else {
                    p.piece_type.label()
                },
                bb: p.bb,
                orientation: p.orientation.as_str(),
                depth: p.depth,
                parent_index: p.parent_idx,
                is_start: i == 0,
                is_portal_room: i == portal_idx,
                on_portal_path: on_path[i],
                chests,
            });
        }

        let start = self.pieces[0];
        Some(StrongholdBlueprint {
            seed: world_seed.to_string(),
            mc_version: mc.as_str().to_string(),
            start_chunk_x,
            start_chunk_z,
            start_x: (start.bb.min_x + start.bb.max_x) / 2,
            start_y: start.bb.min_y,
            start_z: (start.bb.min_z + start.bb.max_z) / 2,
            portal_x: solved.portal_x,
            portal_y: solved.portal_y,
            portal_z: solved.portal_z,
            eye_count: solved.eye_count,
            eye_mask: solved.eye_mask,
            pre_lit: solved.pre_lit,
            exact_guaranteed: solved.exact_guaranteed,
            bounds,
            total_pieces: out_pieces.len(),
            total_libraries,
            total_chests,
            path_indices,
            pieces: out_pieces,
        })
    }

    /// Estimates exact RNG calls consumed by earlier stronghold pieces intersecting `(c_min_x..=c_max_x, c_min_z..=c_max_z)`
    /// assuming solid underground rock (no cave intersections).
    /// Each piece calls `generateBox(0,0,0, w-1,h-1,d-1, true, rng, SMOOTH_STONE_SELECTOR)` plus any chest `nextLong()`.
    fn estimate_prior_rng_calls(
        &self,
        portal_idx: usize,
        c_min_x: i32,
        c_min_z: i32,
        c_max_x: i32,
        c_max_z: i32,
    ) -> u32 {
        let mut calls = 0u32;
        for i in 0..portal_idx {
            let p = self.pieces[i];
            if !p.bb.intersects_xz(c_min_x, c_min_z, c_max_x, c_max_z) {
                continue;
            }
            if p.piece_type == PieceType::FillerCorridor {
                continue;
            }

            // Compute overlap of piece bounding box with chunk XZ
            let ox0 = p.bb.min_x.max(c_min_x);
            let ox1 = p.bb.max_x.min(c_max_x);
            let oz0 = p.bb.min_z.max(c_min_z);
            let oz1 = p.bb.max_z.min(c_max_z);
            let sx = (ox1 - ox0 + 1).max(0) as u32;
            let sz = (oz1 - oz0 + 1).max(0) as u32;
            let sy = (p.bb.max_y - p.bb.min_y + 1).max(0) as u32;

            // Count boundary (isEdge) blocks of the piece's outer shell that fall inside this chunk
            let total_in_chunk = sx * sy * sz;
            let ix0 = (p.bb.min_x + 1).max(c_min_x);
            let ix1 = (p.bb.max_x - 1).min(c_max_x);
            let iz0 = (p.bb.min_z + 1).max(c_min_z);
            let iz1 = (p.bb.max_z - 1).min(c_max_z);
            let interior_in_chunk = if ix1 >= ix0 && iz1 >= iz0 && sy >= 2 {
                ((ix1 - ix0 + 1) as u32) * (sy - 2) * ((iz1 - iz0 + 1) as u32)
            } else {
                0
            };
            calls += total_in_chunk - interior_in_chunk;

            // Add piece-specific extra RNG calls inside postProcess:
            // - WorldgenRandom.nextLong() (used by createChest) calls next(32) TWICE = 2 RNG steps!
            // - Straight calls maybeGenerateBlock(0.1F) 4 times unconditionally for wall torches.
            // - PrisonHall calls generateBox(skipAir=false, SMOOTH_STONE_SELECTOR) for two 1x3x3 cell walls (18 calls).
            match p.piece_type {
                PieceType::Straight => {
                    calls += 4;
                }
                PieceType::PrisonHall => {
                    calls += 18;
                }
                PieceType::ChestCorridor => {
                    let cx = p.world_x(3, 3);
                    let cz = p.world_z(3, 3);
                    if cx >= c_min_x && cx <= c_max_x && cz >= c_min_z && cz <= c_max_z {
                        calls += 2;
                    }
                }
                PieceType::RoomCrossing if p.extra == 2 => {
                    let cx = p.world_x(3, 8);
                    let cz = p.world_z(3, 8);
                    if cx >= c_min_x && cx <= c_max_x && cz >= c_min_z && cz <= c_max_z {
                        calls += 2;
                    }
                }
                PieceType::Library => {
                    let cx1 = p.world_x(3, 5);
                    let cz1 = p.world_z(3, 5);
                    if cx1 >= c_min_x && cx1 <= c_max_x && cz1 >= c_min_z && cz1 <= c_max_z {
                        calls += 2;
                    }
                    if p.extra != 0 {
                        let cx2 = p.world_x(12, 1);
                        let cz2 = p.world_z(12, 1);
                        if cx2 >= c_min_x && cx2 <= c_max_x && cz2 >= c_min_z && cz2 <= c_max_z {
                            calls += 2;
                        }
                    }
                }
                _ => {}
            }
        }
        calls
    }
}

impl Default for StrongholdGenerator {
    fn default() -> Self {
        Self::new()
    }
}

/// Rolls the 12 End Portal Frame `hasEye[0..12]` booleans for a single chunk `(cx, cz)`.
#[inline]
pub fn roll_portal_chunk_eyes(
    world_seed: i64,
    chunk_x: i32,
    chunk_z: i32,
    mc: McVersion,
    prior_rng_calls: u32,
) -> u16 {
    let salt = mc.stronghold_feature_salt();
    if mc.uses_xoroshiro() {
        let dec = Xoroshiro128pp::decoration_seed(world_seed, chunk_x, chunk_z);
        let mut rng = Xoroshiro128pp::from_seed(dec.wrapping_add(salt));
        for _ in 0..prior_rng_calls {
            rng.step();
        }
        rng.skip_760();
        let mut mask = 0u16;
        for i in 0..12 {
            if rng.next_float() > 0.9f32 {
                mask |= 1u16 << i;
            }
        }
        mask
    } else {
        let mut rng = JavaRandom::new(0);
        let dec = rng.set_decoration_seed(world_seed, chunk_x << 4, chunk_z << 4);
        rng.set_feature_seed(dec, salt);
        for _ in 0..(prior_rng_calls + 760) {
            rng.next_float();
        }
        let mut mask = 0u16;
        for i in 0..12 {
            if rng.next_float() > 0.9f32 {
                mask |= 1u16 << i;
            }
        }
        mask
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mc::cubiomes::CubiomesGenerator;

    #[test]
    fn test_verified_7_eye_shared_chunk_split_portal() {
        // Real-world regression seed: Stronghold #85 (-13968, 1, -14165) spans 2 chunks
        // with a ChestCorridor overlapping chunk (-873, -886). Must report exact 7/12 eyes.
        let seed = -6979438443791833367i64;
        let mc = McVersion::Mc1_21_4;
        let g = CubiomesGenerator::new(mc, seed);
        let sh = g.find_strongholds(85)[84];
        let mut sh_gen = StrongholdGenerator::new();
        sh_gen.generate(seed, sh.chunk_x, sh.chunk_z, mc, false);
        let portal = sh_gen.solve_portal(seed, mc).expect("portal room must exist");
        assert_eq!((portal.portal_x, portal.portal_y, portal.portal_z), (-13968, 1, -14165));
        assert_eq!(portal.chunks_spanned, 2);
        assert_eq!(portal.eye_count, 7);
    }

    #[test]
    fn test_two_verified_12_eye_seeds_end_to_end() {
        for (seed, expected_x, expected_z) in [
            (2040984539113960933i64, 1371, 1419),
            (2598577000427963780i64, 633, 1367),
        ] {
            let g = CubiomesGenerator::new(McVersion::Mc1_21_4, seed);
            let strongholds = g.find_strongholds(3);
            let mut sh_gen = StrongholdGenerator::new();

            let mut found_12 = false;
            for sh in &strongholds {
                sh_gen.generate(seed, sh.chunk_x, sh.chunk_z, McVersion::Mc1_21_4, false);
                let portal = sh_gen
                    .solve_portal(seed, McVersion::Mc1_21_4)
                    .expect("portal room must exist");
                if portal.eye_count == 12 {
                    found_12 = true;
                    assert!(
                        (portal.portal_x - expected_x).abs() <= 16
                            && (portal.portal_z - expected_z).abs() <= 16,
                        "12-eye portal coords ({}, {}, {}) too far from expected ({}, {})",
                        portal.portal_x,
                        portal.portal_y,
                        portal.portal_z,
                        expected_x,
                        expected_z
                    );
                    assert!(portal.pre_lit, "12-eye portal must be pre-lit");
                    assert!(portal.exact_guaranteed, "verified 12-eye chunk should be clean");
                    println!(
                        "VERIFIED 12-EYE seed={seed}: portal=({}, {}, {}) chunk=({}, {}) pieces={} exact={}",
                        portal.portal_x,
                        portal.portal_y,
                        portal.portal_z,
                        portal.portal_chunk_x,
                        portal.portal_chunk_z,
                        portal.piece_count,
                        portal.exact_guaranteed
                    );
                }
            }
            assert!(found_12, "Did not find 12-eye portal in Ring 1 for seed {seed}");
        }
    }
}
