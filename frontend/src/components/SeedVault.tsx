import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Bookmark,
  Trash2,
  Download,
  GitCompare,
  ArrowUpRight,
  Search,
  Edit3,
  Check,
  Flame,
} from 'lucide-react';
import { deleteVaultEntry, updateVaultEntry } from '../api';
import { eyeTierColor, type McVersion, type VaultEntry } from '../types';

interface SeedVaultProps {
  entries: VaultEntry[];
  onClose: () => void;
  onRefresh: () => void;
  onOpenSeed: (seed: string, mc: McVersion) => void;
}

export const SeedVault: React.FC<SeedVaultProps> = ({
  entries,
  onClose,
  onRefresh,
  onOpenSeed,
}) => {
  const [query, setQuery] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareMode, setCompareMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNotes, setEditNotes] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => {
      const hay = `${e.seed} ${e.label} ${e.notes} ${e.tags.join(' ')} ${e.spawn_biome} ${e.best_portal_biome}`.toLowerCase();
      return hay.includes(q);
    });
  }, [entries, query]);

  const compareEntries = useMemo(
    () => entries.filter((e) => compareIds.includes(e.id)),
    [entries, compareIds]
  );

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < 4
        ? [...prev, id]
        : prev
    );
  };

  const startEdit = (e: VaultEntry) => {
    setEditingId(e.id);
    setEditLabel(e.label);
    setEditTags(e.tags.join(', '));
    setEditNotes(e.notes);
  };

  const commitEdit = async (id: string) => {
    const tags = editTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await updateVaultEntry(id, {
      label: editLabel.trim() || 'Saved Seed',
      tags,
      notes: editNotes.trim(),
    });
    setEditingId(null);
    onRefresh();
  };

  const handleDelete = async (id: string) => {
    await deleteVaultEntry(id);
    setCompareIds((prev) => prev.filter((x) => x !== id));
    onRefresh();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl bg-[#0e141d] border border-slate-700/80 shadow-[0_24px_80px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-[#121c29] to-[#0e141d]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
              <Bookmark className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Saved Seed Vault ({entries.length})
              </h2>
              <p className="text-xs text-slate-400">
                Persisted locally in t-seedling-vault.json · Compare up to 4 seeds side-by-side
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/api/vault/export?format=csv"
              className="h-8 px-2.5 rounded-lg bg-[#131b26] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-teal-400" />
              CSV
            </a>
            <a
              href="/api/vault/export?format=jsonl"
              className="h-8 px-2.5 rounded-lg bg-[#131b26] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-teal-400" />
              JSONL
            </a>
            <div className="w-px h-5 bg-slate-800 mx-1" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Seed Vault"
              title="Close (Esc)"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="px-5 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 bg-[#0b1017]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search saved seeds by label, tag, biome, or note..."
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#131b26] border border-slate-700/80 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
            />
          </div>

          <button
            type="button"
            disabled={compareIds.length < 2 && !compareMode}
            onClick={() => setCompareMode((v) => !v)}
            className={`h-8 px-3 rounded-lg text-xs font-semibold border transition flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${
              compareMode
                ? 'bg-teal-500 text-slate-950 border-teal-400'
                : 'bg-[#131b26] hover:bg-slate-800 text-teal-300 border-teal-500/40'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>
              {compareMode ? 'Back to List' : `Compare (${compareIds.length}/4)`}
            </span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {entries.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400 space-y-1.5">
              <Bookmark className="w-8 h-8 text-amber-400/35 mx-auto mb-2" />
              <p className="text-slate-200 font-medium">Your Seed Vault is empty</p>
              <p className="text-slate-500">
                Click the Save bookmark button in the top bar (or on any Seed Hunter hit) to
                store seeds with custom notes and tags.
              </p>
            </div>
          ) : compareMode && compareEntries.length >= 2 ? (
            /* Side-by-Side Comparison Matrix */
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-left">
                    <th className="py-2 pr-4 text-[11px] uppercase text-slate-400 w-36">Metric</th>
                    {compareEntries.map((e) => (
                      <th key={e.id} className="py-2 px-3 align-top">
                        <div className="font-semibold text-slate-100 truncate max-w-[180px]">
                          {e.label}
                        </div>
                        <div className="font-mono text-[11px] text-teal-300 mt-0.5">{e.seed}</div>
                        <div className="text-[10px] text-slate-500">Java {e.mc_version}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono">
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Max Eyes</td>
                    {compareEntries.map((e) => {
                      const t = eyeTierColor(e.max_eyes, e.pre_lit);
                      return (
                        <td key={e.id} className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded border font-bold ${t.badgeClass}`}>
                            {e.max_eyes}/12 {e.pre_lit ? '★' : ''}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Ring 1 Best Eyes</td>
                    {compareEntries.map((e) => (
                      <td key={e.id} className="py-2.5 px-3 text-teal-300 font-semibold">
                        {e.ring1_best_eyes}/12
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Ring 1 Closest</td>
                    {compareEntries.map((e) => (
                      <td key={e.id} className="py-2.5 px-3 text-slate-200">
                        {Math.round(e.ring1_closest_dist).toLocaleString()}m
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Average Eyes</td>
                    {compareEntries.map((e) => (
                      <td key={e.id} className="py-2.5 px-3 text-slate-200">
                        {e.avg_eyes.toFixed(2)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Best Portal</td>
                    {compareEntries.map((e) => (
                      <td key={e.id} className="py-2.5 px-3 text-slate-200">
                        <div>
                          ({e.best_portal_x}, {e.best_portal_y}, {e.best_portal_z})
                        </div>
                        <div className="text-[10px] text-slate-400 font-sans">
                          R{e.best_portal_ring} · {Math.round(e.best_portal_dist).toLocaleString()}m ·{' '}
                          {e.best_portal_biome}
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Spawn Biome</td>
                    {compareEntries.map((e) => (
                      <td key={e.id} className="py-2.5 px-3 font-sans text-slate-200">
                        {e.spawn_biome}
                        <div className="font-mono text-[10px] text-slate-500">
                          ({e.spawn_x}, {e.spawn_z})
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-sans text-slate-400">Action</td>
                    {compareEntries.map((e) => (
                      <td key={e.id} className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenSeed(e.seed, e.mc_version as McVersion);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded-md bg-teal-500 hover:bg-teal-400 text-slate-950 font-sans font-semibold text-xs cursor-pointer"
                        >
                          Open on Map
                        </button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            /* Saved Seeds List */
            <div className="space-y-2">
              {filtered.map((e) => {
                const tier = eyeTierColor(e.max_eyes, e.pre_lit);
                const checked = compareIds.includes(e.id);
                const isEditing = editingId === e.id;
                return (
                  <div
                    key={e.id}
                    className={`p-3 rounded-xl border transition ${
                      checked
                        ? 'bg-teal-500/10 border-teal-500/45'
                        : 'bg-[#121925] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(ev) => setEditLabel(ev.target.value)}
                            placeholder="Label"
                            className="h-8 px-2.5 rounded-lg bg-[#0a0e14] border border-slate-700 text-xs text-slate-100"
                          />
                          <input
                            type="text"
                            value={editTags}
                            onChange={(ev) => setEditTags(ev.target.value)}
                            placeholder="Tags (comma-separated)"
                            className="h-8 px-2.5 rounded-lg bg-[#0a0e14] border border-slate-700 text-xs text-slate-100"
                          />
                        </div>
                        <textarea
                          value={editNotes}
                          onChange={(ev) => setEditNotes(ev.target.value)}
                          placeholder="Notes about this seed..."
                          rows={2}
                          className="w-full p-2.5 rounded-lg bg-[#0a0e14] border border-slate-700 text-xs text-slate-100"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-md bg-slate-800 text-xs text-slate-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => commitEdit(e.id)}
                            className="px-3 py-1 rounded-md bg-teal-500 text-slate-950 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCompare(e.id)}
                            title="Select for side-by-side comparison"
                            className="mt-1 accent-teal-400 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded border text-xs font-mono font-bold inline-flex items-center gap-1 ${tier.badgeClass}`}
                              >
                                {e.pre_lit && <Flame className="w-3 h-3 text-amber-300" />}
                                {e.max_eyes}/12
                              </span>
                              <span className="text-xs font-semibold text-slate-100">
                                {e.label}
                              </span>
                              <span className="font-mono text-[11px] text-teal-300">
                                {e.seed}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                {e.mc_version}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <span className="font-mono">
                                Best: ({e.best_portal_x}, {e.best_portal_y}, {e.best_portal_z}) R
                                {e.best_portal_ring}
                              </span>
                              <span>Spawn: {e.spawn_biome}</span>
                              <span className="font-mono">Avg: {e.avg_eyes.toFixed(2)}</span>
                            </div>
                            {(e.tags.length > 0 || e.notes) && (
                              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                {e.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="text-[10px] px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-300 border border-teal-500/25"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                                {e.notes && (
                                  <span className="text-[11px] text-slate-400 italic">
                                    {e.notes}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(e)}
                            title="Edit label, tags & notes"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(e.id)}
                            title="Remove from Vault"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onOpenSeed(e.seed, e.mc_version as McVersion);
                              onClose();
                            }}
                            className="ml-1 h-7 px-2.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/40 text-teal-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
