export interface WaitConfig {
  intervalMs: number;
  timeoutMs: number;
}

export const defaultWaitConfig: WaitConfig = { intervalMs: 1000, timeoutMs: 30000 };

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
 * Polls `predicate` until it returns true or the configured timeout
 * elapses. The predicate is re-invoked every `intervalMs`. A
 * predicate that throws signals a real failure (not "not yet"): the
 * error propagates immediately, while a `PropagationTimeoutError`
 * is the configured time-out signal.
 *
 * The deadline is checked after each probe settles, not by racing an
 * in-flight probe: for an action probe (e.g. createSession) the
 * in-flight call's own outcome determines whether the resource was
 * created, so abandoning it at the deadline could lead a Retry to
 * duplicate the resource. A slow probe therefore extends the wait by
 * at most that probe's duration (the configured timeout is a target,
 * not a hard cancel).
 */
export async function waitFor(predicate: () => boolean | Promise<boolean>): Promise<void> {
  const config = currentConfig;
  const startedAt = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const satisfied = await predicate();
    if (satisfied) {
      return;
    }
    if (Date.now() - startedAt >= config.timeoutMs) {
      throw new PropagationTimeoutError();
    }
    await sleep(config.intervalMs);
  }
}
