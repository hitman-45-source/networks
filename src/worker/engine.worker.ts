import { runScenarioComparison } from '../engine/runner';
import { Simulator } from '../engine/simulator';
import type { WorkerRequest, WorkerResponse } from './protocol';

let simulator: Simulator | null = null;

function post(msg: WorkerResponse): void {
  self.postMessage(msg);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'INIT': {
        simulator = new Simulator(req.config);
        post({
          type: 'SNAPSHOT',
          snapshot: simulator.getSnapshot(),
          finished: simulator.isFinished,
        });
        break;
      }
      case 'STEP': {
        if (!simulator) return;
        simulator.advanceTo(req.targetTimeSec);
        post({
          type: 'SNAPSHOT',
          snapshot: simulator.getSnapshot(),
          finished: simulator.isFinished,
        });
        break;
      }
      case 'TOGGLE_LINK': {
        if (!simulator) return;
        simulator.setLinkState(req.linkId, req.up);
        post({
          type: 'SNAPSHOT',
          snapshot: simulator.getSnapshot(),
          finished: simulator.isFinished,
        });
        break;
      }
      case 'UPDATE_LINK': {
        if (!simulator) return;
        simulator.updateLinkParams(req.linkId, req.patch);
        post({
          type: 'SNAPSHOT',
          snapshot: simulator.getSnapshot(),
          finished: simulator.isFinished,
        });
        break;
      }
      case 'RUN_COMPARE': {
        const results = runScenarioComparison(req.scenarios, {
          ...req.options,
          onProgress: (scenarioId, seedIndex, totalSeeds) => {
            post({
              type: 'COMPARE_PROGRESS',
              requestId: req.requestId,
              scenarioId,
              seedIndex,
              totalSeeds,
            });
          },
        });
        post({
          type: 'COMPARE_DONE',
          requestId: req.requestId,
          results,
        });
        break;
      }
    }
  } catch (err) {
    post({
      type: 'ERROR',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
