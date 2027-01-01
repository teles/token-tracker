import { claudeProvider } from './claude';
import { copilotProvider } from './copilot';
import type { QuotaProvider } from './types';

/** Registry of available providers. Add new subscription providers here. */
export const providers: QuotaProvider[] = [copilotProvider, claudeProvider];

export function getProviders(): QuotaProvider[] {
  return providers;
}
