import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppTab } from '../components/layout/TopNav';
import type { LiveSettings } from '../components/live/ControlBar';
import { SCENARIOS } from '../engine/presets';

export interface DemoStep {
  id: number;
  title: string;
  caption: string;
  durationSec: number;
  badge: string;
}

export const DEMO_STEPS: DemoStep[] = [
  {
    id: 0,
    title: '1. Normal Department Load',
    caption:
      'Running Baseline (RIP + Reno + DropTail + FIFO) with normal Voice, LMS browsing, and bulk downloads across the 20 Mbps ISP uplink.',
    durationSec: 28,
    badge: '0:00 – 0:28',
  },
  {
    id: 1,
    title: '2. Background Flood Enabled',
    caption:
      'A 12 Mbps UDP flood starts from Wi-Fi AP toward the Internet. Bottleneck utilization spikes as queues begin filling.',
    durationSec: 28,
    badge: '0:28 – 0:56',
  },
  {
    id: 2,
    title: '3. Loss & Delay Climb',
    caption:
      'Speeding up playback (protocol timers unchanged). DropTail overflows trigger packet drops and TCP Reno halves cwnd repeatedly.',
    durationSec: 30,
    badge: '0:56 – 1:26',
  },
  {
    id: 3,
    title: '4. Switch to Proposed Stack',
    caption:
      'Switching to OSPF + CUBIC + RED with ECN + Priority QoS (35% high cap). Watch amber ECN rings warn TCP senders and Voice delay stay lower.',
    durationSec: 32,
    badge: '1:26 – 1:58',
  },
  {
    id: 4,
    title: '5. Link Failure & OSPF Rerouting',
    caption:
      'Failing link L_CORE_R1 (Core ↔ R1). OSPF immediately floods a fresh LSA and reroutes west-wing traffic via R1 → R2 → CORE.',
    durationSec: 32,
    badge: '1:58 – 2:30',
  },
  {
    id: 5,
    title: '6. Fair 5-Seed Comparison',
    caption:
      'Running Baseline, Improved Routing, and Proposed across 5 identical seeds. Inspect exact mean/min/max numbers and honest trade-offs.',
    durationSec: 30,
    badge: '2:30 – 3:00',
  },
];

interface UseGuidedDemoCallbacks {
  applyDemoConfig: (patch: Partial<LiveSettings>, speed: number) => void;
  failCoreR1: () => void;
  switchTab: (tab: AppTab) => void;
  runDemoCompare: () => void;
  stopPlayback: () => void;
}

export function useGuidedDemo(callbacks: UseGuidedDemoCallbacks) {
  const [active, setActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [elapsedInStep, setElapsedInStep] = useState(0);
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;

  const enterStep = useCallback((idx: number) => {
    setStepIndex(idx);
    setElapsedInStep(0);
    const cb = cbRef.current;

    switch (idx) {
      case 0:
        cb.switchTab('live');
        cb.applyDemoConfig(
          {
            scenarioId: 'baseline',
            ispBandwidthMbps: 20,
            floodEnabled: false,
            failureDetection: 'link-down-signal',
            routingProtocol: SCENARIOS.baseline.routingProtocol,
            tcpVariant: SCENARIOS.baseline.tcpVariant,
            queueDiscipline: SCENARIOS.baseline.queueDiscipline,
            scheduler: SCENARIOS.baseline.scheduler,
            highClassCapRatio: SCENARIOS.baseline.highClassCapRatio,
          },
          4
        );
        break;
      case 1:
        cb.switchTab('live');
        cb.applyDemoConfig(
          {
            scenarioId: 'baseline',
            floodEnabled: true,
            routingProtocol: SCENARIOS.baseline.routingProtocol,
            tcpVariant: SCENARIOS.baseline.tcpVariant,
            queueDiscipline: SCENARIOS.baseline.queueDiscipline,
            scheduler: SCENARIOS.baseline.scheduler,
          },
          5
        );
        break;
      case 2:
        cb.switchTab('live');
        cb.applyDemoConfig({ floodEnabled: true }, 10);
        break;
      case 3:
        cb.switchTab('live');
        cb.applyDemoConfig(
          {
            scenarioId: 'proposed',
            ispBandwidthMbps: 20,
            floodEnabled: true,
            failureDetection: 'link-down-signal',
            routingProtocol: SCENARIOS.proposed.routingProtocol,
            tcpVariant: SCENARIOS.proposed.tcpVariant,
            queueDiscipline: SCENARIOS.proposed.queueDiscipline,
            scheduler: SCENARIOS.proposed.scheduler,
            highClassCapRatio: SCENARIOS.proposed.highClassCapRatio,
          },
          10
        );
        break;
      case 4:
        cb.switchTab('live');
        // Fail L_CORE_R1 right after step enters so viewer catches the reroute live
        setTimeout(() => {
          cbRef.current.failCoreR1();
        }, 1200);
        break;
      case 5:
        cb.stopPlayback();
        cb.switchTab('compare');
        cb.runDemoCompare();
        break;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const step = DEMO_STEPS[stepIndex];
    const timer = window.setInterval(() => {
      setElapsedInStep((prev) => {
        const next = prev + 0.5;
        if (next >= step.durationSec) {
          if (stepIndex < DEMO_STEPS.length - 1) {
            enterStep(stepIndex + 1);
            return 0;
          } else {
            setActive(false);
            return step.durationSec;
          }
        }
        return next;
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, [active, stepIndex, enterStep]);

  const start = useCallback(() => {
    setActive(true);
    enterStep(0);
  }, [enterStep]);

  const stop = useCallback(() => {
    setActive(false);
  }, []);

  const next = useCallback(() => {
    if (stepIndex < DEMO_STEPS.length - 1) {
      enterStep(stepIndex + 1);
    } else {
      setActive(false);
    }
  }, [stepIndex, enterStep]);

  const prev = useCallback(() => {
    if (stepIndex > 0) {
      enterStep(stepIndex - 1);
    }
  }, [stepIndex, enterStep]);

  return {
    active,
    step: DEMO_STEPS[stepIndex],
    stepIndex,
    totalSteps: DEMO_STEPS.length,
    progressPct: Math.min(100, (elapsedInStep / DEMO_STEPS[stepIndex].durationSec) * 100),
    start,
    stop,
    next,
    prev,
  };
}
