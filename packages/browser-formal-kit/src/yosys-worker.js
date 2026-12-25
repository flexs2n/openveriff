import { runCoverClosure } from "./cover-engine.js";
import { runMutationQualification } from "./mutation-engine.js";
import {
  elaborateAndLint,
  runEquivalenceCheck,
  runFormalCheck,
  runLivenessCheck,
  runUnboundedProve,
  runVacuityGuard,
} from "./yosys-engine.js";

const HANDLERS = {
  elaborateAndLint,
  runVacuityGuard,
  runFormalCheck,
  runUnboundedProve,
  runLivenessCheck,
  runEquivalenceCheck,
  runCoverClosure,
  runMutationQualification,
};

self.addEventListener("message", async (event) => {
  const { id, op, payload } = event.data || {};
  const handler = HANDLERS[op];
  if (!handler) {
    self.postMessage({ id, ok: false, error: `Unknown worker operation: ${op}` });
    return;
  }
  try {
    const result = await handler(payload);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
});
