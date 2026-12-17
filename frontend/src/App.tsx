import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchAnalysis,
  fetchGpuInfo,
  fetchPresets,
  fetchVault,
  saveVaultEntry,
} from './api';
import { TopBar } from './components/TopBar';
import { BiomeMap, type MapCameraCommand } from './components/BiomeMap';
import { PortalList } from './components/PortalList';
import { PortalDetail } from './components/PortalDetail';
import { SeedHunter } from './components/SeedHunter';
import { StrongholdBlueprint } from './components/StrongholdBlueprint';
import { SeedVault } from './components/SeedVault';
import { Triangulator } from './components/Triangulator';
import {
  analysisToVaultEntry,
  STRUCTURE_CATALOG,
  type Dimension,
  type GpuInfo,
  type MapLayers,
  type McVersion,
  type PortalInfo,
  type PresetSeed,
  type SeedAnalysis,
  type StructureKind,
  type TriangulationSolution,
  type TriangulationThrow,
  type VaultEntry,
} from './types';

const DEFAULT_SEED = '2040984539113960933';

function random64BitSeedString(): string {
  const arr = new BigInt64Array(1);
  crypto.getRandomValues(arr);
  return arr[0].toString();
}

export const App: React.FC = () => {
  const [seedInput, setSeedInput] = useState<string>(DEFAULT_SEED);
  const [mcVersion, setMcVersion] = useState<McVersion>('1.21.4');
  const [dimension, setDimension] = useState<Dimension>('overworld');
  const [analysis, setAnalysis] = useState<SeedAnalysis | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [presets, setPresets] = useState<PresetSeed[]>([]);
  const [gpuInfo, setGpuInfo] = useState<GpuInfo | null>(null);
  const [vaultEntries, setVaultEntries] = useState<VaultEntry[]>([]);

  const [selectedPortalId, setSelectedPortalId] = useState<number | null>(null);
  const [hoveredPortalId, setHoveredPortalId] = useState<number | null>(null);
  const [cameraCommand, setCameraCommand] = useState<MapCameraCommand | null>(null);

  // Power-tool modals & panels
  const [hunterOpen, setHunterOpen] = useState<boolean>(false);
  const [vaultOpen, setVaultOpen] = useState<boolean>(false);
  const [blueprintPortal, setBlueprintPortal] = useState<PortalInfo | null>(null);
  const [triangulatorOpen, setTriangulatorOpen] = useState<boolean>(false);
  const [triangulationThrows, setTriangulationThrows] = useState<TriangulationThrow[]>([]);
  const [triangulationSolution, setTriangulationSolution] =
    useState<TriangulationSolution | null>(null);

  const [layers, setLayers] = useState<MapLayers>({
    portals: true,
    rings: true,
    grid: true,
    spawn: true,
    borders: true,
    portalLabels: true,
    slimeChunks: false,
    netherLinkedPortals: true,
  });

  const [enabledStructures, setEnabledStructures] = useState<StructureKind[]>(() =>
    STRUCTURE_CATALOG.filter((s) => s.defaultEnabled).map((s) => s.kind)
  );

  const camCmdSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const issueCameraCommand = useCallback((x: number, z: number, blocksPerPx: number) => {
    camCmdSeq.current += 1;
    setCameraCommand({ id: camCmdSeq.current, x, z, blocksPerPx });
  }, []);

  const refreshVault = useCallback(() => {
    fetchVault().then(setVaultEntries).catch(() => {});
  }, []);

  useEffect(() => {
    fetchPresets().then(setPresets).catch(() => {});
    fetchGpuInfo().then(setGpuInfo).catch(() => {});
    refreshVault();
  }, [refreshVault]);

  const loadSeed = useCallback(
    async (
      nextSeed: string,
      nextMc: McVersion,
      focusTarget?: { x: number; z: number }
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setLoading(true);
      setError(null);

      try {
        const res = await fetchAnalysis(nextSeed, nextMc, ctrl.signal);
        setAnalysis(res);

        if (focusTarget) {
          const match = res.portals.find(
            (p) =>
              Math.abs(p.portal_x - focusTarget.x) <= 32 &&
              Math.abs(p.portal_z - focusTarget.z) <= 32
          );
          if (match) {
            setSelectedPortalId(match.id);
            const div = dimension === 'nether' ? 8 : 1;
            issueCameraCommand(match.portal_x / div, match.portal_z / div, dimension === 'nether' ? 1.5 : 5);
          } else {
            setSelectedPortalId(res.portals[0]?.id ?? null);
            issueCameraCommand(focusTarget.x, focusTarget.z, 6);
          }
        } else if (res.portals.length > 0 && res.portals[0].eye_count >= 12) {
          const top = res.portals[0];
          setSelectedPortalId(top.id);
          if (dimension === 'overworld') {
            issueCameraCommand(top.portal_x, top.portal_z, 10);
          }
        } else {
          setSelectedPortalId(null);
          if (dimension === 'overworld') {
            issueCameraCommand(res.spawn_x, res.spawn_z, 14);
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Failed to analyze seed');
        }
      } finally {
        setLoading(false);
      }
    },
    [issueCameraCommand, dimension]
  );

  useEffect(() => {
    loadSeed(DEFAULT_SEED, '1.21.4');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmitSeed = useCallback(
    (newSeed: string, overrideMc?: McVersion) => {
      const targetMc = overrideMc ?? mcVersion;
      setSeedInput(newSeed);
      if (overrideMc) setMcVersion(overrideMc);
      loadSeed(newSeed, targetMc);
    },
    [mcVersion, loadSeed]
  );

  const handleChangeVersion = useCallback(
    (nextMc: McVersion) => {
      setMcVersion(nextMc);
      loadSeed(seedInput, nextMc);
    },
    [seedInput, loadSeed]
  );

  const handleRandomSeed = useCallback(() => {
    const s = random64BitSeedString();
    setSeedInput(s);
    loadSeed(s, mcVersion);
  }, [mcVersion, loadSeed]);

  const handleToggleLayer = useCallback((key: keyof MapLayers) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleToggleStructure = useCallback((kind: StructureKind) => {
    setEnabledStructures((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]
    );
  }, []);

  const handleSetDimensionStructures = useCallback((dim: Dimension, enabled: boolean) => {
    const dimKinds = STRUCTURE_CATALOG.filter((s) => s.dim === dim).map((s) => s.kind);
    setEnabledStructures((prev) => {
      const others = prev.filter((k) => !dimKinds.includes(k));
      return enabled ? [...others, ...dimKinds] : others;
    });
  }, []);

  const handleSelectPortalFromList = useCallback(
    (portal: PortalInfo) => {
      setSelectedPortalId(portal.id);
      if (dimension === 'end') {
        setDimension('overworld');
        issueCameraCommand(portal.portal_x, portal.portal_z, 4);
      } else if (dimension === 'nether') {
        issueCameraCommand(portal.nether_x, portal.nether_z, 1.2);
      } else {
        issueCameraCommand(portal.portal_x, portal.portal_z, 4);
      }
    },
    [dimension, issueCameraCommand]
  );

  const handleSelectPortalFromMap = useCallback((portal: PortalInfo | null) => {
    setSelectedPortalId(portal ? portal.id : null);
  }, []);

  const handleSaveCurrentSeed = useCallback(async () => {
    if (!analysis) return;
    const entry = analysisToVaultEntry(analysis);
    await saveVaultEntry(entry);
    refreshVault();
  }, [analysis, refreshVault]);

  const isCurrentSaved = useMemo(() => {
    if (!analysis) return false;
    return vaultEntries.some(
      (e) => e.seed === analysis.seed && e.mc_version === analysis.mc_version
    );
  }, [analysis, vaultEntries]);

  const selectedPortal = useMemo(() => {
    if (!analysis || selectedPortalId === null) return null;
    return analysis.portals.find((p) => p.id === selectedPortalId) ?? null;
  }, [analysis, selectedPortalId]);

  return (
    <div className="w-screen h-screen flex flex-col bg-[#0a0e14] text-slate-100 overflow-hidden">
      <TopBar
        seedInput={seedInput}
        mcVersion={mcVersion}
        dimension={dimension}
        analysis={analysis}
        loading={loading}
        presets={presets}
        gpuInfo={gpuInfo}
        vaultCount={vaultEntries.length}
        isCurrentSaved={isCurrentSaved}
        onSubmitSeed={handleSubmitSeed}
        onChangeVersion={handleChangeVersion}
        onChangeDimension={setDimension}
        onRandomSeed={handleRandomSeed}
        onSaveCurrentSeed={handleSaveCurrentSeed}
        onOpenVault={() => setVaultOpen(true)}
        onOpenHunter={() => setHunterOpen(true)}
      />

      {error && (
        <div className="bg-rose-500/15 border-b border-rose-500/35 px-4 py-2 text-xs text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="underline hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Interactive Multi-Dimension Biome & Structure Map */}
        <div className="relative flex-1 min-w-0 h-full flex">
          <BiomeMap
            seed={analysis?.seed ?? seedInput}
            mcVersion={mcVersion}
            dimension={dimension}
            analysis={analysis}
            selectedPortalId={selectedPortalId}
            hoveredPortalId={hoveredPortalId}
            cameraCommand={cameraCommand}
            layers={layers}
            enabledStructures={enabledStructures}
            triangulatorOpen={triangulatorOpen}
            triangulationThrows={triangulationThrows}
            triangulationSolution={triangulationSolution}
            onToggleLayer={handleToggleLayer}
            onToggleStructure={handleToggleStructure}
            onSetDimensionStructures={handleSetDimensionStructures}
            onToggleTriangulator={() => setTriangulatorOpen((v) => !v)}
            onSelectPortal={handleSelectPortalFromMap}
            onHoverPortal={setHoveredPortalId}
          />

          {/* Floating Eye-of-Ender Triangulator Panel (Top-Left below legend) */}
          {triangulatorOpen && (
            <div className="absolute top-14 left-3.5 z-25">
              <Triangulator
                throws={triangulationThrows}
                analysis={analysis}
                onChangeThrows={setTriangulationThrows}
                onSolutionChange={setTriangulationSolution}
                onFlyTo={(x, z, bpp) => {
                  if (dimension !== 'overworld') setDimension('overworld');
                  issueCameraCommand(x, z, bpp);
                }}
                onSelectPortal={(p) => setSelectedPortalId(p.id)}
                onClose={() => setTriangulatorOpen(false)}
              />
            </div>
          )}

          {/* Floating End Portal Inspector Card */}
          {selectedPortal && (
            <div className="absolute top-16 right-3.5 z-25">
              <PortalDetail
                portal={selectedPortal}
                onClose={() => setSelectedPortalId(null)}
                onFocusMap={(p) => {
                  if (dimension === 'nether') {
                    issueCameraCommand(p.nether_x, p.nether_z, 1);
                  } else {
                    if (dimension === 'end') setDimension('overworld');
                    issueCameraCommand(p.portal_x, p.portal_z, 3);
                  }
                }}
                onOpenBlueprint={(p) => setBlueprintPortal(p)}
              />
            </div>
          )}
        </div>

        {/* Right End Portals Sidebar */}
        <PortalList
          analysis={analysis}
          loading={loading}
          selectedPortalId={selectedPortalId}
          hoveredPortalId={hoveredPortalId}
          onSelectPortal={handleSelectPortalFromList}
          onHoverPortal={setHoveredPortalId}
        />
      </main>

      {/* Interactive Stronghold 2D/3D Blueprint Modal */}
      {blueprintPortal && analysis && (
        <StrongholdBlueprint
          seed={analysis.seed}
          mcVersion={mcVersion}
          portal={blueprintPortal}
          onClose={() => setBlueprintPortal(null)}
        />
      )}

      {/* Streaming Multi-Million CPU & GPU Seed Hunter Modal */}
      {hunterOpen && (
        <SeedHunter
          mcVersion={mcVersion}
          onClose={() => setHunterOpen(false)}
          onOpenSeed={(seed, px, pz) => {
            setSeedInput(seed);
            setDimension('overworld');
            loadSeed(
              seed,
              mcVersion,
              px !== undefined && pz !== undefined ? { x: px, z: pz } : undefined
            );
          }}
          onVaultChanged={refreshVault}
        />
      )}

      {/* Persistent Seed Vault & Compare Modal */}
      {vaultOpen && (
        <SeedVault
          entries={vaultEntries}
          onClose={() => setVaultOpen(false)}
          onRefresh={refreshVault}
          onOpenSeed={(seed, mc) => {
            setSeedInput(seed);
            setMcVersion(mc);
            setDimension('overworld');
            loadSeed(seed, mc);
          }}
        />
      )}
    </div>
  );
};

export default App;
