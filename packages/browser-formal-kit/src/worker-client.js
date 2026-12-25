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

const DIRECT_HANDLERS = {
  elaborateAndLint,
  runVacuityGuard,
  runFormalCheck,
  runUnboundedProve,
  runLivenessCheck,
  runEquivalenceCheck,
  runCoverClosure,
  runMutationQualification,
};

export class FormalWorkerClient {
  constructor(options = {}) {
    this.workerFactory = options.workerFactory || null;
    this.timeoutMs = options.timeoutMs || 35000;
    this.maxRunsPerWorker = options.maxRunsPerWorker || 20;
    this.worker = null;
    this.runCount = 0;
    this.seq = 0;
  }

  ensureWorker() {
    if (this.worker && this.runCount >= this.maxRunsPerWorker) {
      this.dispose();
    }
    if (!this.worker && typeof this.workerFactory === "function") {
      this.worker = this.workerFactory();
      this.runCount = 0;
    }
    return this.worker;
  }

  dispose() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.runCount = 0;
    }
  }

  async invoke(op, payload) {
    const worker = this.ensureWorker();
    if (!worker) {
      const fn = DIRECT_HANDLERS[op];
      if (!fn) {
        throw new Error(`Unknown operation: ${op}`);
      }
      return fn(payload);
    }

    const id = ++this.seq;
    this.runCount += 1;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.dispose();
        resolve({
          engine: "@yowasp/yosys",
          method: op,
          status: "INCONCLUSIVE",
          rawLog: `Worker timed out after ${this.timeoutMs} ms and was cleanly terminated.`,
          durationMs: this.timeoutMs,
        });
      }, this.timeoutMs);

      const onMessage = (event) => {
        if (event.data?.id !== id) {
          return;
        }
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        if (event.data.ok) {
          resolve(event.data.result);
        } else {
          reject(new Error(event.data.error || "Worker execution failed"));
        }
      };

      const onError = (err) => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        this.dispose();
        reject(new Error(err?.message || "Formal Web Worker crashed"));
      };

      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage({ id, op, payload });
    });
  }

  elaborateAndLint(payload) {
    return this.invoke("elaborateAndLint", payload);
  }

  runVacuityGuard(payload) {
    return this.invoke("runVacuityGuard", payload);
  }

  runFormalCheck(payload) {
    return this.invoke("runFormalCheck", payload);
  }

  runUnboundedProve(payload) {
    return this.invoke("runUnboundedProve", payload);
  }

  runLivenessCheck(payload) {
    return this.invoke("runLivenessCheck", payload);
  }

  runEquivalenceCheck(payload) {
    return this.invoke("runEquivalenceCheck", payload);
  }

  runCoverClosure(payload) {
    return this.invoke("runCoverClosure", payload);
  }

  runMutationQualification(payload) {
    return this.invoke("runMutationQualification", payload);
  }
}
