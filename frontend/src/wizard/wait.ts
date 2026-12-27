export interface WaitConfig {
  intervalMs: number;
  timeoutMs: number;
}

export const defaultWaitConfig: WaitConfig = { intervalMs: 500, timeoutMs: 15000 };

let currentConfig: WaitConfig = defaultWaitConfig;

export function setWaitConfig(config: WaitConfig): void {
  currentConfig = config;
}

export class PropagationTimeoutError extends Error {
  constructor() {
    super('Propagation timed out');
    this.name = 'PropagationTimeoutError';
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Polls `predicate` until it returns true or the configured timeout elapses.
 * The predicate is re-invoked every `intervalMs`.
 */
export async function waitFor(predicate: () => boolean | Promise<boolean>): Promise<void> {
  const config = currentConfig;
  const startedAt = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    let satisfied = false;
    try {
      satisfied = await predicate();
    } catch {
      satisfied = false;
    }
    if (satisfied) {
      return;
    }
    if (Date.now() - startedAt >= config.timeoutMs) {
      throw new PropagationTimeoutError();
    }
    await sleep(config.intervalMs);
  }
}
