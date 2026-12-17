use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultEntry {
    pub id: String,
    pub seed: String,
    pub seed_input: String,
    pub mc_version: String,
    pub label: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub notes: String,
    pub max_eyes: u8,
    pub pre_lit: bool,
    pub avg_eyes: f64,
    pub spawn_x: i32,
    pub spawn_z: i32,
    pub spawn_biome: String,
    pub best_portal_x: i32,
    pub best_portal_y: i32,
    pub best_portal_z: i32,
    pub best_portal_ring: i32,
    pub best_portal_dist: f64,
    pub best_portal_biome: String,
    pub best_eye_mask: u16,
    #[serde(default)]
    pub ring1_best_eyes: u8,
    #[serde(default)]
    pub ring1_closest_dist: f64,
    #[serde(default)]
    pub eye_distribution: Vec<u32>,
    pub saved_at: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VaultPatch {
    pub label: Option<String>,
    pub tags: Option<Vec<String>>,
    pub notes: Option<String>,
}

pub struct SeedVault {
    path: PathBuf,
    entries: RwLock<Vec<VaultEntry>>,
}

impl SeedVault {
    pub fn load_default() -> Self {
        let path = PathBuf::from("t-seedling-vault.json");
        let entries = if path.exists() {
            std::fs::read_to_string(&path)
                .ok()
                .and_then(|s| serde_json::from_str::<Vec<VaultEntry>>(&s).ok())
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        Self {
            path,
            entries: RwLock::new(entries),
        }
    }

    fn persist_locked(&self, entries: &[VaultEntry]) {
        if let Ok(json) = serde_json::to_string_pretty(entries) {
            let tmp = self.path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, &self.path);
            }
        }
    }

    pub fn list(&self) -> Vec<VaultEntry> {
        let mut v = self.entries.read().clone();
        v.sort_by(|a, b| b.saved_at.cmp(&a.saved_at));
        v
    }

    pub fn upsert(&self, mut entry: VaultEntry) -> VaultEntry {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        entry.saved_at = now;
        if entry.id.trim().is_empty() {
            entry.id = format!("{}_{}", entry.seed, entry.mc_version);
        }

        let mut guard = self.entries.write();
        if let Some(existing) = guard
            .iter_mut()
            .find(|e| e.seed == entry.seed && e.mc_version == entry.mc_version)
        {
            entry.id = existing.id.clone();
            if entry.notes.is_empty() && !existing.notes.is_empty() {
                entry.notes = existing.notes.clone();
            }
            if entry.tags.is_empty() && !existing.tags.is_empty() {
                entry.tags = existing.tags.clone();
            }
            *existing = entry.clone();
        } else {
            guard.push(entry.clone());
        }
        self.persist_locked(&guard);
        entry
    }

    pub fn update(&self, id: &str, patch: VaultPatch) -> Option<VaultEntry> {
        let mut guard = self.entries.write();
        let item = guard.iter_mut().find(|e| e.id == id)?;
        if let Some(label) = patch.label {
            item.label = label;
        }
        if let Some(tags) = patch.tags {
            item.tags = tags;
        }
        if let Some(notes) = patch.notes {
            item.notes = notes;
        }
        let cloned = item.clone();
        self.persist_locked(&guard);
        Some(cloned)
    }

    pub fn delete(&self, id: &str) -> bool {
        let mut guard = self.entries.write();
        let before = guard.len();
        guard.retain(|e| e.id != id);
        let removed = guard.len() != before;
        if removed {
            self.persist_locked(&guard);
        }
        removed
    }

    pub fn export_csv(&self) -> String {
        let entries = self.list();
        let mut out = String::from(
            "seed,mc_version,label,max_eyes,pre_lit,avg_eyes,best_portal_x,best_portal_y,best_portal_z,best_portal_ring,best_portal_dist,best_portal_biome,spawn_x,spawn_z,spawn_biome,tags,notes\n",
        );
        for e in entries {
            let esc = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
            out.push_str(&format!(
                "{},{},{},{},{},{:.2},{},{},{},{},{:.1},{},{},{},{},{},{}\n",
                e.seed,
                e.mc_version,
                esc(&e.label),
                e.max_eyes,
                e.pre_lit,
                e.avg_eyes,
                e.best_portal_x,
                e.best_portal_y,
                e.best_portal_z,
                e.best_portal_ring,
                e.best_portal_dist,
                esc(&e.best_portal_biome),
                e.spawn_x,
                e.spawn_z,
                esc(&e.spawn_biome),
                esc(&e.tags.join(";")),
                esc(&e.notes),
            ));
        }
        out
    }

    pub fn export_jsonl(&self) -> String {
        let entries = self.list();
        let mut out = String::new();
        for e in entries {
            if let Ok(line) = serde_json::to_string(&e) {
                out.push_str(&line);
                out.push('\n');
            }
        }
        out
    }
}
