import { CommandError } from '../runner';
import { subtractMonthsUtc } from '../time';
import type { ProviderContext, ProviderResult, QuotaProvider, UsageWindow } from './types';

const GH_TIMEOUT_MS = 10_000;

interface RawSnapshot {
  credits_used?: unknown;
  entitlement?: unknown;
  has_quota?: unknown;
  percent_remaining?: unknown;
  quota_remaining?: unknown;
  remaining?: unknown;
  token_based_billing?: unknown;
  unlimited?: unknown;
}

interface RawPayload {
  copilot_plan?: unknown;
  quota_reset_date?: unknown;
  quota_reset_date_utc?: unknown;
  quota_snapshots?: unknown;
}

const WINDOW_LABELS: Record<string, string> = {
  premium_interactions: 'Interações premium',
  chat: 'Chat',
  completions: 'Autocompletar'
};

function humanizeId(id: string): string {
  return id
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function resolveResetInstant(payload: RawPayload): string | null {
  if (typeof payload.quota_reset_date_utc === 'string') {
    const parsed = Date.parse(payload.quota_reset_date_utc);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  if (typeof payload.quota_reset_date === 'string') {
    const parsed = Date.parse(`${payload.quota_reset_date}T00:00:00.000Z`);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return null;
}

/**
 * Returns null when usage cannot be determined for a limited window (neither
 * `credits_used` nor a `remaining` to derive it from): reporting zero used would
 * wrongly claim the whole quota is left.
 */
function buildWindow(id: string, raw: RawSnapshot, resetAt: string): UsageWindow | null {
  const label = WINDOW_LABELS[id] ?? humanizeId(id);
  const unlimited = raw.unlimited === true;
  const tokenBasedBilling = raw.token_based_billing === true;
  const windowStart = subtractMonthsUtc(new Date(resetAt), 1).toISOString();
  const notes: string[] = [];

  const creditsUsedRaw = asFiniteNumber(raw.credits_used);
  const entitlement = asFiniteNumber(raw.entitlement);
  const remainingRaw = asFiniteNumber(raw.remaining) ?? asFiniteNumber(raw.quota_remaining);

  if (raw.has_quota === false) {
    notes.push('O provedor indica que não há cota ativa para esta janela.');
  }

  if (unlimited) {
    notes.push('Cota ilimitada neste plano.');
    return {
      id,
      label,
      unit: tokenBasedBilling ? 'tokens' : 'credits',
      used: creditsUsedRaw ?? 0,
      limit: null,
      remaining: null,
      resetAt,
      windowStart,
      unlimited: true,
      tokenBasedBilling,
      notes
    };
  }

  if (entitlement === 0) {
    notes.push('Plano sem cota incluída para esta janela (entitlement zero).');
    return {
      id,
      label,
      unit: tokenBasedBilling ? 'tokens' : 'credits',
      used: creditsUsedRaw ?? 0,
      limit: 0,
      remaining: 0,
      resetAt,
      windowStart,
      unlimited: false,
      tokenBasedBilling,
      notes
    };
  }

  if (tokenBasedBilling) {
    notes.push('Cobrança baseada em tokens: os valores são estimativas de tokens, não de interações.');
  }

  const limit = entitlement;

  let creditsUsed: number;
  if (creditsUsedRaw !== null) {
    creditsUsed = creditsUsedRaw;
  } else if (limit !== null && remainingRaw !== null) {
    creditsUsed = Math.max(0, limit - remainingRaw);
    notes.push('Uso derivado de entitlement - remaining ("credits_used" ausente na resposta).');
  } else {
    return null;
  }

  const remaining = remainingRaw ?? (limit !== null ? Math.max(0, limit - creditsUsed) : null);

  return {
    id,
    label,
    unit: tokenBasedBilling ? 'tokens' : 'credits',
    used: creditsUsed,
    limit,
    remaining,
    resetAt,
    windowStart,
    unlimited: false,
    tokenBasedBilling,
    notes
  };
}

function describeCommandError(error: CommandError): string {
  if (error.code === 'ENOENT') {
    return 'gh (GitHub CLI) não encontrado no PATH. Instale o GitHub CLI para usar o provedor Copilot.';
  }
  if (error.timedOut) {
    return 'Tempo esgotado ao consultar o gh para o Copilot.';
  }
  const stderr = error.stderr.toLowerCase();
  if (
    stderr.includes('auth') ||
    stderr.includes('http 401') ||
    stderr.includes('not logged') ||
    stderr.includes('gh auth login')
  ) {
    return 'gh não está autenticado. Rode `gh auth login` para usar o provedor Copilot.';
  }
  const firstLine = error.stderr.split('\n').map((line) => line.trim()).find(Boolean);
  return `Falha ao executar gh: ${firstLine ?? error.message}`;
}

export const copilotProvider: QuotaProvider = {
  id: 'copilot',
  label: 'GitHub Copilot',

  async fetch(context: ProviderContext): Promise<ProviderResult> {
    const base = { providerId: this.id, providerLabel: this.label };
    const ghBin = context.env.TOKEN_TRACKER_GH_BIN || 'gh';

    let stdout: string;
    try {
      const result = await context.run(ghBin, ['api', '/copilot_internal/user'], {
        timeoutMs: GH_TIMEOUT_MS
      });
      stdout = result.stdout;
    } catch (error) {
      if (error instanceof CommandError) {
        return { ...base, ok: false, error: describeCommandError(error) };
      }
      return { ...base, ok: false, error: `Erro inesperado ao consultar o Copilot: ${String(error)}` };
    }

    let payload: RawPayload;
    try {
      payload = JSON.parse(stdout) as RawPayload;
    } catch {
      return {
        ...base,
        ok: false,
        error: 'Resposta do gh não é um JSON válido (endpoint interno do Copilot pode ter mudado).'
      };
    }

    if (!isObject(payload) || !isObject(payload.quota_snapshots)) {
      return {
        ...base,
        ok: false,
        error:
          'Formato inesperado em /copilot_internal/user: falta "quota_snapshots". Este endpoint é interno e pode ter mudado.'
      };
    }

    const resetAt = resolveResetInstant(payload);
    if (!resetAt) {
      return {
        ...base,
        ok: false,
        error: 'Formato inesperado em /copilot_internal/user: data de reset ausente ou inválida.'
      };
    }

    const snapshots = payload.quota_snapshots as Record<string, unknown>;
    const windows: UsageWindow[] = [];
    for (const [id, raw] of Object.entries(snapshots)) {
      if (!isObject(raw)) {
        continue;
      }
      const window = buildWindow(id, raw as RawSnapshot, resetAt);
      if (!window) {
        return {
          ...base,
          ok: false,
          error: `Formato inesperado em /copilot_internal/user: a janela "${id}" não traz "credits_used" nem "remaining", então não dá para saber o uso.`
        };
      }
      windows.push(window);
    }

    if (windows.length === 0) {
      return {
        ...base,
        ok: false,
        error: 'Nenhuma janela de cota reconhecida em /copilot_internal/user.'
      };
    }

    const warnings: string[] = [];
    if (typeof payload.copilot_plan !== 'string') {
      warnings.push('Plano do Copilot não reportado.');
    }

    return {
      ...base,
      ok: true,
      snapshot: {
        providerId: this.id,
        providerLabel: this.label,
        windows,
        dataCapturedAt: context.clock.now().toISOString(),
        warnings
      }
    };
  }
};
