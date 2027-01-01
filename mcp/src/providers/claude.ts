import { DAY_MS, HOUR_MS } from '../time';
import { resolveClaudeDataFile } from './paths';
import type { ProviderContext, ProviderResult, QuotaProvider, UsageWindow } from './types';

/** Shape persisted by the status line helper (only documented rate-limit fields + a timestamp). */
export interface ClaudeStoredData {
  capturedAt?: unknown;
  rate_limits?: unknown;
}

interface WindowConfig {
  id: string;
  label: string;
  /** Window length in ms, used to estimate when the window started. */
  lengthMs: number | null;
}

const WINDOW_CONFIG: Record<string, WindowConfig> = {
  five_hour: { id: 'five_hour', label: 'Limite de 5 horas', lengthMs: 5 * HOUR_MS },
  seven_day: { id: 'seven_day', label: 'Limite de 7 dias', lengthMs: 7 * DAY_MS },
  spend_limit: { id: 'spend_limit', label: 'Limite de gasto', lengthMs: null }
};

const PERIOD_LENGTH_MS: Record<string, number> = {
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
  monthly: 30 * DAY_MS
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function epochSecondsToIso(value: unknown): string | null {
  const seconds = asFiniteNumber(value);
  if (seconds === null) {
    return null;
  }
  return new Date(seconds * 1000).toISOString();
}

function buildWindow(
  key: string,
  raw: Record<string, unknown>,
  now: Date,
  capturedAt: Date
): UsageWindow | null {
  const config = WINDOW_CONFIG[key];
  if (!config) {
    return null;
  }

  const resetAt = epochSecondsToIso(raw.resets_at);
  if (!resetAt) {
    return null;
  }

  const notes: string[] = [];
  const usedUsd = asFiniteNumber(raw.used_usd);
  const limitUsd = asFiniteNumber(raw.limit_usd);
  const usedPercentage = asFiniteNumber(raw.used_percentage);

  let unit: UsageWindow['unit'] = 'percent';
  let used: number;
  let limit: number | null;
  let remaining: number | null;

  if (key === 'spend_limit' && usedUsd !== null && limitUsd !== null && limitUsd > 0) {
    unit = 'usd';
    used = usedUsd;
    limit = limitUsd;
    remaining = Math.max(0, limitUsd - usedUsd);
  } else if (usedPercentage !== null) {
    unit = 'percent';
    used = usedPercentage;
    limit = 100;
    remaining = Math.max(0, 100 - usedPercentage);
  } else {
    return null;
  }

  let lengthMs = config.lengthMs;
  if (lengthMs === null) {
    const period = typeof raw.period === 'string' ? raw.period : '';
    lengthMs = PERIOD_LENGTH_MS[period] ?? null;
    if (period) {
      notes.push(`Período do limite de gasto: ${period}.`);
    }
  }
  const windowStart = lengthMs !== null ? new Date(new Date(resetAt).getTime() - lengthMs).toISOString() : null;

  const resetDate = new Date(resetAt);
  if (resetDate.getTime() <= now.getTime()) {
    notes.push('A janela já resetou desde a captura; o valor não representa o período atual.');
  }

  const ageMs = now.getTime() - capturedAt.getTime();
  if (lengthMs !== null && ageMs > lengthMs) {
    notes.push('Dados mais antigos que a própria janela; provavelmente desatualizados.');
  } else if (ageMs > HOUR_MS) {
    notes.push('Dados com mais de 1 hora; podem estar desatualizados.');
  }

  return {
    id: config.id,
    label: config.label,
    unit,
    used,
    limit,
    remaining,
    resetAt,
    windowStart,
    unlimited: false,
    tokenBasedBilling: false,
    notes
  };
}

export const claudeProvider: QuotaProvider = {
  id: 'claude',
  label: 'Claude Code',

  async fetch(context: ProviderContext): Promise<ProviderResult> {
    const base = { providerId: this.id, providerLabel: this.label };
    const dataFile = resolveClaudeDataFile(context.env);

    const content = await context.readFile(dataFile);
    if (content === null) {
      return {
        ...base,
        ok: false,
        error:
          'Sem dados do Claude Code. Configure o status line para gravar os limites (veja mcp/README.md).'
      };
    }

    let parsed: ClaudeStoredData;
    try {
      parsed = JSON.parse(content) as ClaudeStoredData;
    } catch {
      return { ...base, ok: false, error: `Arquivo de dados do Claude inválido (JSON): ${dataFile}` };
    }

    if (!isObject(parsed) || !isObject(parsed.rate_limits)) {
      return {
        ...base,
        ok: false,
        error: 'Arquivo de dados do Claude sem o campo "rate_limits".'
      };
    }

    const capturedAtMs = typeof parsed.capturedAt === 'string' ? Date.parse(parsed.capturedAt) : NaN;
    if (Number.isNaN(capturedAtMs)) {
      return { ...base, ok: false, error: 'Arquivo de dados do Claude sem carimbo de tempo (capturedAt) válido.' };
    }
    const capturedAt = new Date(capturedAtMs);
    const now = context.clock.now();

    const rateLimits = parsed.rate_limits as Record<string, unknown>;
    const windows: UsageWindow[] = [];
    for (const key of Object.keys(WINDOW_CONFIG)) {
      const raw = rateLimits[key];
      if (!isObject(raw)) {
        continue;
      }
      const window = buildWindow(key, raw, now, capturedAt);
      if (window) {
        windows.push(window);
      }
    }

    if (windows.length === 0) {
      return {
        ...base,
        ok: false,
        error:
          'Nenhuma janela de limite reconhecida no arquivo do Claude. Os limites só aparecem para assinantes Pro/Max/Ultra após a primeira resposta.'
      };
    }

    return {
      ...base,
      ok: true,
      snapshot: {
        providerId: this.id,
        providerLabel: this.label,
        windows,
        dataCapturedAt: capturedAt.toISOString(),
        warnings: []
      }
    };
  }
};
