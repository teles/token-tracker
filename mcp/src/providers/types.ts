import type { Clock } from '../clock';
import type { CommandRunner } from '../runner';

export type QuotaUnit = 'percent' | 'credits' | 'tokens' | 'usd';

/** A single usage window within a provider (e.g. monthly premium credits, 5h limit). */
export interface UsageWindow {
  /** Stable id within the provider, e.g. "premium_interactions", "five_hour". */
  id: string;
  /** Portuguese label shown to the user. */
  label: string;
  unit: QuotaUnit;
  /** Amount consumed so far, in `unit`. */
  used: number;
  /** Entitlement/limit in `unit`. `null` when unlimited. */
  limit: number | null;
  /** Remaining in `unit`. `null` when unlimited. */
  remaining: number | null;
  /** Instant (UTC ISO 8601) when the window resets. */
  resetAt: string;
  /** Best-effort instant (UTC ISO 8601) when the window started; used to estimate pace. */
  windowStart: string | null;
  unlimited: boolean;
  /** True when the provider reports usage via token-based billing (interpretation limited). */
  tokenBasedBilling: boolean;
  /** Non-fatal notes about this window (stale data, already reset, zero entitlement, ...). */
  notes: string[];
}

export interface ProviderSnapshot {
  providerId: string;
  providerLabel: string;
  windows: UsageWindow[];
  /** Instant (UTC ISO 8601) the underlying data was captured. */
  dataCapturedAt: string;
  warnings: string[];
}

export interface ProviderResult {
  providerId: string;
  providerLabel: string;
  ok: boolean;
  snapshot?: ProviderSnapshot;
  /** Clear, user-facing error in Portuguese when `ok` is false. */
  error?: string;
}

export interface ProviderContext {
  clock: Clock;
  run: CommandRunner;
  env: NodeJS.ProcessEnv;
  /** Reads a UTF-8 file, resolving to null when it does not exist. */
  readFile: (path: string) => Promise<string | null>;
}

/** Small interface so additional subscription providers can be added later. */
export interface QuotaProvider {
  id: string;
  label: string;
  fetch(context: ProviderContext): Promise<ProviderResult>;
}
