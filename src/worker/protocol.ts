import type { ScenarioDefinition } from '../engine/presets';
import type { CompareOptions, ScenarioComparisonResult } from '../engine/runner';
import type { LinkConfig, ScenarioId, SimConfig, SimSnapshot } from '../engine/types';

export type WorkerRequest =
  | { type: 'INIT'; config: SimConfig }
  | { type: 'STEP'; targetTimeSec: number }
  | { type: 'TOGGLE_LINK'; linkId: string; up: boolean }
  | {
      type: 'UPDATE_LINK';
      linkId: string;
      patch: Partial<Pick<LinkConfig, 'bandwidthMbps' | 'propagationDelayMs' | 'queueSizePackets' | 'routingCost'>>;
    }
  | {
      type: 'RUN_COMPARE';
      requestId: number;
      scenarios: ScenarioDefinition[];
      options: CompareOptions;
    };

export type WorkerResponse =
  | { type: 'SNAPSHOT'; snapshot: SimSnapshot; finished: boolean }
  | {
      type: 'COMPARE_PROGRESS';
      requestId: number;
      scenarioId: ScenarioId;
      seedIndex: number;
      totalSeeds: number;
    }
  | { type: 'COMPARE_DONE'; requestId: number; results: ScenarioComparisonResult[] }
  | { type: 'ERROR'; message: string };
