import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScenarioDefinition } from '../engine/presets';
import type { CompareOptions, ScenarioComparisonResult } from '../engine/runner';
import type { LinkConfig, ScenarioId, SimConfig, SimSnapshot } from '../engine/types';
import type { WorkerRequest, WorkerResponse } from '../worker/protocol';

export interface HistoryPoint {
  t: number;
  lossPct: number;
  avgDelayMs: number;
  voiceDelayMs: number;
  throughputMbps: number;
  utilPct: number;
}

const MAX_HISTORY = 60;
/** Real-time simulation step base ratio: 1x = 0.25 sim seconds per wall second (clear packet visuals) */
const BASE_SIM_SEC_PER_WALL_SEC = 0.25;

export interface CompareProgressState {
  running: boolean;
  scenarioId?: ScenarioId;
  seedIndex: number;
  totalSeeds: number;
  completedCount: number;
  totalCount: number;
}

export function useSimulatorWorker(initialConfig: SimConfig) {
  const workerRef = useRef<Worker | null>(null);
  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(2); // 0.5x .. 20x
  const [error, setError] = useState<string | null>(null);

  const [compareResults, setCompareResults] = useState<ScenarioComparisonResult[] | null>(null);
  const [compareProgress, setCompareProgress] = useState<CompareProgressState>({
    running: false,
    seedIndex: 0,
    totalSeeds: 5,
    completedCount: 0,
    totalCount: 15,
  });

  const simTimeRef = useRef(0);
  const targetTimeRef = useRef(0);
  const durationRef = useRef(initialConfig.durationSec);
  const stepInFlightRef = useRef(false);
  const lastHistorySampleRef = useRef(-1);
  const compareReqIdRef = useRef(0);

  const postToWorker = useCallback((msg: WorkerRequest) => {
    workerRef.current?.postMessage(msg);
  }, []);

  // Boot worker once
  useEffect(() => {
    const worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'SNAPSHOT') {
        stepInFlightRef.current = false;
        simTimeRef.current = msg.snapshot.simTimeSec;
        setSnapshot(msg.snapshot);
        setIsFinished(msg.finished);
        if (msg.finished) {
          setIsPlaying(false);
        }

        // Sample sparkline history at ~0.25 s intervals in sim time
        const t = msg.snapshot.simTimeSec;
        if (t === 0 || t - lastHistorySampleRef.current >= 0.25) {
          lastHistorySampleRef.current = t;
          const m = msg.snapshot.metrics;
          setHistory((prev) => {
            const point: HistoryPoint = {
              t: Number(t.toFixed(2)),
              lossPct: Number(m.packetLossPct.toFixed(2)),
              avgDelayMs: Number(m.avgDelayMs.toFixed(2)),
              voiceDelayMs: Number(m.voiceAvgDelayMs.toFixed(2)),
              throughputMbps: Number(m.throughputMbps.toFixed(2)),
              utilPct: Number(m.bottleneckUtilizationPct.toFixed(1)),
            };
            const next = prev.length >= MAX_HISTORY ? prev.slice(prev.length - MAX_HISTORY + 1) : prev;
            return [...next, point];
          });
        }
      } else if (msg.type === 'COMPARE_PROGRESS') {
        if (msg.requestId !== compareReqIdRef.current) return;
        setCompareProgress((prev) => ({
          ...prev,
          running: true,
          scenarioId: msg.scenarioId,
          seedIndex: msg.seedIndex,
          totalSeeds: msg.totalSeeds,
          completedCount: prev.completedCount + 1,
        }));
      } else if (msg.type === 'COMPARE_DONE') {
        if (msg.requestId !== compareReqIdRef.current) return;
        setCompareResults(msg.results);
        setCompareProgress((prev) => ({ ...prev, running: false }));
      } else if (msg.type === 'ERROR') {
        stepInFlightRef.current = false;
        setError(msg.message);
        setIsPlaying(false);
        setCompareProgress((prev) => ({ ...prev, running: false }));
      }
    };

    durationRef.current = initialConfig.durationSec;
    simTimeRef.current = 0;
    targetTimeRef.current = 0;
    lastHistorySampleRef.current = -1;
    worker.postMessage({ type: 'INIT', config: initialConfig } satisfies WorkerRequest);

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Smooth animation pump: playbackSpeed ONLY scales targetTimeRef progression, never engine math
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastWallMs = performance.now();

    const tick = (nowMs: number) => {
      const dtWallSec = Math.min(0.1, (nowMs - lastWallMs) / 1000);
      lastWallMs = nowMs;

      if (!stepInFlightRef.current && simTimeRef.current < durationRef.current) {
        const simDelta = dtWallSec * BASE_SIM_SEC_PER_WALL_SEC * playbackSpeed;
        const nextTarget = Math.min(durationRef.current, Math.max(simTimeRef.current, targetTimeRef.current) + simDelta);
        targetTimeRef.current = nextTarget;
        stepInFlightRef.current = true;
        postToWorker({ type: 'STEP', targetTimeSec: nextTarget });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, postToWorker]);

  const reset = useCallback(
    (config: SimConfig, autoPlay = false) => {
      setError(null);
      setIsPlaying(false);
      setIsFinished(false);
      setHistory([]);
      durationRef.current = config.durationSec;
      simTimeRef.current = 0;
      targetTimeRef.current = 0;
      lastHistorySampleRef.current = -1;
      stepInFlightRef.current = false;
      postToWorker({ type: 'INIT', config });
      if (autoPlay) {
        setTimeout(() => setIsPlaying(true), 30);
      }
    },
    [postToWorker]
  );

  const togglePlay = useCallback(() => {
    if (isFinished) return;
    setIsPlaying((p) => !p);
  }, [isFinished]);

  const toggleLink = useCallback(
    (linkId: string, up: boolean) => {
      postToWorker({ type: 'TOGGLE_LINK', linkId, up });
    },
    [postToWorker]
  );

  const updateLink = useCallback(
    (
      linkId: string,
      patch: Partial<Pick<LinkConfig, 'bandwidthMbps' | 'propagationDelayMs' | 'queueSizePackets' | 'routingCost'>>
    ) => {
      postToWorker({ type: 'UPDATE_LINK', linkId, patch });
    },
    [postToWorker]
  );

  const runCompare = useCallback(
    (scenarios: ScenarioDefinition[], options: CompareOptions) => {
      const requestId = ++compareReqIdRef.current;
      const totalSeeds = options.seeds?.length ?? 5;
      setError(null);
      setCompareProgress({
        running: true,
        scenarioId: scenarios[0]?.id,
        seedIndex: 0,
        totalSeeds,
        completedCount: 0,
        totalCount: scenarios.length * totalSeeds,
      });
      postToWorker({ type: 'RUN_COMPARE', requestId, scenarios, options });
    },
    [postToWorker]
  );

  return {
    snapshot,
    history,
    isPlaying,
    setIsPlaying,
    isFinished,
    playbackSpeed,
    setPlaybackSpeed,
    error,
    reset,
    togglePlay,
    toggleLink,
    updateLink,
    compareResults,
    compareProgress,
    runCompare,
  };
}
