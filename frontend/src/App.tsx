import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchAnalysis, fetchPresets } from './api';
import { TopBar } from './components/TopBar';
import { BiomeMap, type MapCameraCommand } from './components/BiomeMap';
import { PortalList } from './components/PortalList';
import { PortalDetail } from './components/PortalDetail';
import { BatchScanner } from './components/BatchScanner';
import type {
  MapLayers,
  McVersion,
  PortalInfo,
  PresetSeed,
  SeedAnalysis,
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
  const [analysis, setAnalysis] = useState<SeedAnalysis | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [presets, setPresets] = useState<PresetSeed[]>([]);

  const [selectedPortalId, setSelectedPortalId] = useState<number | null>(null);
  const [hoveredPortalId, setHoveredPortalId] = useState<number | null>(null);
  const [cameraCommand, setCameraCommand] = useState<MapCameraCommand | null>(null);
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);

  const [layers, setLayers] = useState<MapLayers>({
    portals: true,
    rings: true,
    grid: true,
    spawn: true,
    borders: true,
    portalLabels: true,
  });

  const camCmdSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const issueCameraCommand = useCallback((x: number, z: number, blocksPerPx: number) => {
    camCmdSeq.current += 1;
    setCameraCommand({ id: camCmdSeq.current, x, z, blocksPerPx });
  }, []);

  // Load curated presets once
  useEffect(() => {
    fetchPresets().then(setPresets).catch(() => {});
  }, []);

  // Analyze seed whenever seedInput or mcVersion changes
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

        // Auto-select top portal if it's a high-eye hit or if we were given a target
        if (focusTarget) {
          const match = res.portals.find(
            (p) =>
              Math.abs(p.portal_x - focusTarget.x) <= 32 &&
              Math.abs(p.portal_z - focusTarget.z) <= 32
          );
          if (match) {
            setSelectedPortalId(match.id);
            issueCameraCommand(match.portal_x, match.portal_z, 5);
          } else {
            setSelectedPortalId(res.portals[0]?.id ?? null);
            issueCameraCommand(focusTarget.x, focusTarget.z, 6);
          }
        } else if (res.portals.length > 0 && res.portals[0].eye_count >= 12) {
          const top = res.portals[0];
          setSelectedPortalId(top.id);
          issueCameraCommand(top.portal_x, top.portal_z, 10);
        } else {
          setSelectedPortalId(null);
          issueCameraCommand(res.spawn_x, res.spawn_z, 14);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Failed to analyze seed');
        }
      } finally {
        setLoading(false);
      }
    },
    [issueCameraCommand]
  );

  useEffect(() => {
    loadSeed(DEFAULT_SEED, '1.21.4');
  }, [loadSeed]);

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

  const handleSelectPortalFromList = useCallback(
    (portal: PortalInfo) => {
      setSelectedPortalId(portal.id);
      issueCameraCommand(portal.portal_x, portal.portal_z, 4);
    },
    [issueCameraCommand]
  );

  const handleSelectPortalFromMap = useCallback((portal: PortalInfo | null) => {
    setSelectedPortalId(portal ? portal.id : null);
  }, []);

  const selectedPortal = useMemo(() => {
    if (!analysis || selectedPortalId === null) return null;
    return analysis.portals.find((p) => p.id === selectedPortalId) ?? null;
  }, [analysis, selectedPortalId]);

  return (
    <div className="w-screen h-screen flex flex-col bg-[#0a0e14] text-slate-100 overflow-hidden">
      <TopBar
        seedInput={seedInput}
        mcVersion={mcVersion}
        analysis={analysis}
        loading={loading}
        presets={presets}
        onSubmitSeed={handleSubmitSeed}
        onChangeVersion={handleChangeVersion}
        onRandomSeed={handleRandomSeed}
        onOpenScanner={() => setScannerOpen(true)}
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
        {/* Interactive Biome Map */}
        <div className="relative flex-1 min-w-0 h-full flex">
          <BiomeMap
            seed={analysis?.seed ?? seedInput}
            mcVersion={mcVersion}
            analysis={analysis}
            selectedPortalId={selectedPortalId}
            hoveredPortalId={hoveredPortalId}
            cameraCommand={cameraCommand}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            onSelectPortal={handleSelectPortalFromMap}
            onHoverPortal={setHoveredPortalId}
          />

          {/* Floating End Portal Inspector Card (docked below top-right controls so bottom-left HUD is never obstructed) */}
          {selectedPortal && (
            <div className="absolute top-16 right-3.5 z-25">
              <PortalDetail
                portal={selectedPortal}
                onClose={() => setSelectedPortalId(null)}
                onFocusMap={(p) => issueCameraCommand(p.portal_x, p.portal_z, 3)}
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

      {/* High-Speed Multi-Seed Batch Scanner Modal */}
      {scannerOpen && (
        <BatchScanner
          mcVersion={mcVersion}
          onClose={() => setScannerOpen(false)}
          onOpenSeed={(seed, px, pz) => {
            setSeedInput(seed);
            loadSeed(
              seed,
              mcVersion,
              px !== undefined && pz !== undefined ? { x: px, z: pz } : undefined
            );
          }}
        />
      )}
    </div>
  );
};

export default App;
