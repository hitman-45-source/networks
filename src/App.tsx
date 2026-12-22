import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useMemo, useState } from 'react';
import { AmbientBackground } from './components/layout/AmbientBackground';
import { DemoBanner } from './components/layout/DemoBanner';
import { TopNav, type AppTab } from './components/layout/TopNav';
import type { LiveSettings } from './components/live/ControlBar';
import { DEFAULT_SEEDS, SCENARIOS } from './engine/presets';
import { createDefaultNodes } from './engine/topology';
import type { SimConfig } from './engine/types';
import { useGuidedDemo } from './hooks/useGuidedDemo';
import { useSimulatorWorker } from './hooks/useSimulatorWorker';
import { AnalysisPage } from './pages/AnalysisPage';
import { ComparePage } from './pages/ComparePage';
import { DesignPage } from './pages/DesignPage';
import { LivePage } from './pages/LivePage';

const DEFAULT_DURATION_SEC = 60;
const DEFAULT_WARMUP_SEC = 3;

const INITIAL_SETTINGS: LiveSettings = {
  scenarioId: 'proposed',
  ispBandwidthMbps: 20,
  floodEnabled: false,
  floodRateMbps: 12,
  failureDetection: 'link-down-signal',
  routingProtocol: SCENARIOS.proposed.routingProtocol,
  tcpVariant: SCENARIOS.proposed.tcpVariant,
  queueDiscipline: SCENARIOS.proposed.queueDiscipline,
  scheduler: SCENARIOS.proposed.scheduler,
  highClassCapRatio: SCENARIOS.proposed.highClassCapRatio,
};

function buildConfig(settings: LiveSettings, durationSec = DEFAULT_DURATION_SEC): SimConfig {
  return {
    seed: DEFAULT_SEEDS[0],
    durationSec,
    warmupSec: DEFAULT_WARMUP_SEC,
    ispBandwidthMbps: settings.ispBandwidthMbps,
    routingProtocol: settings.routingProtocol,
    failureDetection: settings.failureDetection,
    tcpVariant: settings.tcpVariant,
    queueDiscipline: settings.queueDiscipline,
    scheduler: settings.scheduler,
    highClassCapRatio: settings.highClassCapRatio,
    floodEnabled: settings.floodEnabled,
    floodRateMbps: settings.floodRateMbps,
    routerProcessingDelayMs: 0.05,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('live');
  const [settings, setSettings] = useState<LiveSettings>(INITIAL_SETTINGS);
  const nodes = useMemo(() => createDefaultNodes(0.05), []);

  const initialConfig = useMemo(() => buildConfig(INITIAL_SETTINGS), []);
  const worker = useSimulatorWorker(initialConfig);

  const handleSettingsChange = useCallback(
    (patch: Partial<LiveSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        worker.reset(buildConfig(next), worker.isPlaying);
        return next;
      });
    },
    [worker]
  );

  const handleReset = useCallback(() => {
    worker.reset(buildConfig(settings), false);
  }, [settings, worker]);

  const demo = useGuidedDemo({
    applyDemoConfig: (patch, speed) => {
      worker.setPlaybackSpeed(speed);
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        worker.reset(buildConfig(next), true);
        return next;
      });
    },
    failCoreR1: () => worker.toggleLink('L_CORE_R1', false),
    switchTab: setActiveTab,
    runDemoCompare: () =>
      worker.runCompare(
        [SCENARIOS.baseline, SCENARIOS['improved-routing'], SCENARIOS.proposed],
        {
          ispBandwidthMbps: 20,
          durationSec: 40,
          warmupSec: 3,
          failureDetection: 'link-down-signal',
          floodEnabled: true,
          floodRateMbps: 12,
          failureTimeSec: 10,
          failureLinkId: 'L_CORE_R1',
        }
      ),
    stopPlayback: () => worker.setIsPlaying(false),
  });

  return (
    <div className="min-h-screen text-[#0F2A1D]">
      {activeTab !== 'live' && (
        <>
          <AmbientBackground />
          <TopNav
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            onStartDemo={demo.active ? demo.stop : demo.start}
            demoActive={demo.active}
          />
        </>
      )}

      <main
        className={
          activeTab === 'live'
            ? 'h-screen w-screen overflow-hidden'
            : 'mx-auto max-w-[1440px] px-4 py-5 sm:px-6'
        }
      >
        {worker.error && (
          <div className="mb-4 rounded-2xl border border-[#E11D48]/40 bg-[#FFE4E6] px-4 py-2.5 text-xs font-medium text-[#9F1239]">
            Simulation error: {worker.error}
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            className={activeTab === 'live' ? 'h-full w-full' : ''}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            {activeTab === 'live' && (
              <LivePage
                nodes={nodes}
                settings={settings}
                snapshot={worker.snapshot}
                history={worker.history}
                isPlaying={worker.isPlaying}
                isFinished={worker.isFinished}
                durationSec={DEFAULT_DURATION_SEC}
                warmupSec={DEFAULT_WARMUP_SEC}
                playbackSpeed={worker.playbackSpeed}
                demoActive={demo.active}
                onStartDemo={demo.active ? demo.stop : demo.start}
                onNavigateTab={setActiveTab}
                onTogglePlay={worker.togglePlay}
                onReset={handleReset}
                onSpeedChange={worker.setPlaybackSpeed}
                onSettingsChange={handleSettingsChange}
                onToggleLink={worker.toggleLink}
                onUpdateLink={worker.updateLink}
              />
            )}
            {activeTab === 'compare' && (
              <ComparePage
                liveSettings={settings}
                compareResults={worker.compareResults}
                compareProgress={worker.compareProgress}
                latestPerLink={worker.snapshot?.metrics.perLink ?? []}
                onRunCompare={worker.runCompare}
              />
            )}
            {activeTab === 'analysis' && (
              <AnalysisPage
                compareResults={worker.compareResults}
                onGoToCompare={() => setActiveTab('compare')}
              />
            )}
            {activeTab === 'design' && <DesignPage />}
          </motion.div>
        </AnimatePresence>
      </main>

      <DemoBanner
        active={demo.active}
        step={demo.step}
        stepIndex={demo.stepIndex}
        totalSteps={demo.totalSteps}
        progressPct={demo.progressPct}
        onPrev={demo.prev}
        onNext={demo.next}
        onStop={demo.stop}
      />
    </div>
  );
}
