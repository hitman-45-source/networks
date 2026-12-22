import { BarChart3, BookOpen, Gauge, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppTab } from '../components/layout/TopNav';
import type { LiveSettings } from '../components/live/ControlBar';
import { NightCampusScene } from '../components/scene/NightCampusScene';
import { NODE_WORLD_POS, type RoomSpec } from '../components/scene/campusLayout';
import {
  BottomMetricDock,
  BrandLegendPanel,
  CollapsibleSettingsPanel,
  EventTimelineWidget,
  TopControlPill,
} from '../components/scene/hud/CampusHud';
import { DeviceDrawer } from '../components/scene/hud/DeviceDrawer';
import type { LinkConfig, NodeConfig, SimSnapshot } from '../engine/types';
import type { HistoryPoint } from '../hooks/useSimulatorWorker';

interface LivePageProps {
  nodes: NodeConfig[];
  settings: LiveSettings;
  snapshot: SimSnapshot | null;
  history: HistoryPoint[];
  isPlaying: boolean;
  isFinished: boolean;
  durationSec: number;
  warmupSec: number;
  playbackSpeed: number;
  demoActive: boolean;
  lowGraphics?: boolean;
  onStartDemo: () => void;
  onNavigateTab: (tab: AppTab) => void;
  onTogglePlay: () => void;
  onReset: () => void;
  onSpeedChange: (speed: number) => void;
  onSettingsChange: (patch: Partial<LiveSettings>) => void;
  onToggleLink: (linkId: string, up: boolean) => void;
  onUpdateLink: (
    linkId: string,
    patch: Partial<Pick<LinkConfig, 'bandwidthMbps' | 'propagationDelayMs' | 'queueSizePackets' | 'routingCost'>>
  ) => void;
}

/**
 * Night Campus 3D Live Simulation — full-screen immersive viewport with floating glass HUD.
 */
export function LivePage({
  nodes,
  settings,
  snapshot,
  history,
  isPlaying,
  isFinished,
  durationSec,
  warmupSec,
  playbackSpeed,
  demoActive,
  onStartDemo,
  onNavigateTab,
  onTogglePlay,
  onReset,
  onSpeedChange,
  onSettingsChange,
  onToggleLink,
}: LivePageProps) {
  const [topView, setTopView] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const [lowGraphics, setLowGraphics] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    pos: [number, number, number];
    target: [number, number, number];
  } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const selectedNode = selectedNodeId ? nodes.find((n) => n.id === selectedNodeId) ?? null : null;
  const selectedLink = selectedLinkId
    ? snapshot?.links.find((l) => l.id === selectedLinkId) ?? null
    : null;
  const routingTable =
    selectedNodeId && snapshot?.routingTables[selectedNodeId]
      ? snapshot.routingTables[selectedNodeId]
      : null;

  const handleRoomClick = (room: RoomSpec) => {
    setSelectedLinkId(null);
    setSelectedNodeId(room.nodeId);
    setFocusTarget({
      pos: [room.cx, topView ? 12 : 6.2, room.cz + (topView ? 0.01 : 7.8)],
      target: [room.cx, 0.3, room.cz],
    });
  };

  const handleSelectDevice = (nodeId: string) => {
    setSelectedLinkId(null);
    setSelectedNodeId(nodeId);
    const pos = NODE_WORLD_POS[nodeId];
    if (!pos) return;
    setFocusTarget({
      pos: [pos[0], topView ? 12 : 5.8, pos[2] + (topView ? 0.01 : 7.2)],
      target: [pos[0], 0.35, pos[2]],
    });
  };

  const handleClickLink = (linkId: string) => {
    setSelectedNodeId(null);
    setSelectedLinkId(linkId);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      {/* Full-bleed 3D Night Campus Stage */}
      <NightCampusScene
        topView={topView}
        resetToken={resetToken}
        snapshot={snapshot}
        selectedNodeId={selectedNodeId}
        selectedLinkId={selectedLinkId}
        focusTarget={focusTarget}
        onRoomClick={handleRoomClick}
        onSelectDevice={handleSelectDevice}
        onClickLink={handleClickLink}
        reducedMotion={reducedMotion}
        lowGraphics={lowGraphics}
      />

      {/* Top-Left Flex Column: Legend + Settings stacked so they NEVER overlap */}
      <div className="pointer-events-auto fixed left-4 top-4 z-30 flex w-[236px] flex-col gap-2.5">
        <BrandLegendPanel conservation={snapshot?.metrics.conservation} warmupSec={warmupSec} />
        <CollapsibleSettingsPanel
          open={settingsOpen}
          settings={settings}
          onToggleOpen={() => setSettingsOpen((v) => !v)}
          onSettingsChange={onSettingsChange}
        />
      </div>

      {/* Top-Centre: Slim Scenario + Playback + Speed + Guided Demo Pill */}
      <TopControlPill
        settings={settings}
        isPlaying={isPlaying}
        isFinished={isFinished}
        simTimeSec={snapshot?.simTimeSec ?? 0}
        durationSec={durationSec}
        warmupSec={warmupSec}
        playbackSpeed={playbackSpeed}
        demoActive={demoActive}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen((v) => !v)}
        onTogglePlay={onTogglePlay}
        onReset={onReset}
        onSpeedChange={onSpeedChange}
        onSettingsChange={onSettingsChange}
        onStartDemo={onStartDemo}
      />

      {/* Top-Right Compact View + Screen Rail */}
      <div className="pointer-events-auto fixed right-4 top-4 z-30 flex items-start gap-2">
        {/* Screen shortcuts */}
        <div className="glass-pill hidden items-center gap-0.5 p-1 sm:flex">
          <button
            type="button"
            onClick={() => onNavigateTab('compare')}
            title="Compare scenarios"
            className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#476356] transition hover:bg-[#DDF8E9] hover:text-[#0F2A1D]"
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#137A48]" />
            <span className="hidden lg:inline">Compare</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('analysis')}
            title="Measured analysis"
            className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#476356] transition hover:bg-[#DDF8E9] hover:text-[#0F2A1D]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#137A48]" />
            <span className="hidden lg:inline">Analysis</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('design')}
            title="Network design & IP plan"
            className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#476356] transition hover:bg-[#DDF8E9] hover:text-[#0F2A1D]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#137A48]" />
            <span className="hidden lg:inline">Design</span>
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="glass-panel flex overflow-hidden p-0.5">
            <button
              type="button"
              onClick={() => {
                setTopView(true);
                setFocusTarget(null);
              }}
              className={`rounded-[20px] px-2.5 py-1 font-mono text-[10px] font-semibold transition ${
                topView
                  ? 'bg-[#7AE6A7] text-[#0F2A1D]'
                  : 'text-[#476356] hover:text-[#0F2A1D]'
              }`}
            >
              2D
            </button>
            <button
              type="button"
              onClick={() => {
                setTopView(false);
                setFocusTarget(null);
              }}
              className={`rounded-[20px] px-2.5 py-1 font-mono text-[10px] font-semibold transition ${
                !topView
                  ? 'bg-[#7AE6A7] text-[#0F2A1D]'
                  : 'text-[#476356] hover:text-[#0F2A1D]'
              }`}
            >
              3D
            </button>
          </div>
          <button
            type="button"
            title="Reset camera view"
            onClick={() => {
              setSelectedNodeId(null);
              setSelectedLinkId(null);
              setFocusTarget(null);
              setResetToken((n) => n + 1);
            }}
            className="glass-pill ml-auto flex h-8 w-8 items-center justify-center text-[#137A48] transition hover:bg-[#DDF8E9]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={lowGraphics ? 'Low graphics ON (click for full quality)' : 'Low graphics mode'}
            onClick={() => setLowGraphics((v) => !v)}
            className={`glass-pill ml-auto flex h-8 w-8 items-center justify-center transition ${
              lowGraphics
                ? 'bg-[#7AE6A7] border-[#137A48]/40 text-[#0F2A1D]'
                : 'text-[#137A48] hover:bg-[#DDF8E9]'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Right-Side Drawer (opens ONLY when a device or link is selected) */}
      <DeviceDrawer
        selectedNode={selectedNode}
        selectedLink={selectedLink}
        allLinks={snapshot?.links ?? []}
        routingTable={routingTable}
        onClose={() => {
          setSelectedNodeId(null);
          setSelectedLinkId(null);
        }}
        onToggleLink={onToggleLink}
      />

      {/* Bottom-Left: Collapsible Event Timeline */}
      <EventTimelineWidget logs={snapshot?.recentLogs ?? []} />

      {/* Bottom Dock: 5 Live Metric Tiles with Sparklines */}
      <BottomMetricDock metrics={snapshot?.metrics ?? null} history={history} />
    </div>
  );
}
