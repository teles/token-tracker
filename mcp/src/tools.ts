import type { Clock } from './clock';
import type { CommandRunner } from './runner';
import { getProviders } from './providers/registry';
import type { ProviderContext, ProviderResult, QuotaUnit } from './providers/types';
import {
  analyzeBudget,
  analyzeProjection,
  analyzeRemaining,
  type PlannedDaysInput
} from './analysis';

export interface ServerDeps {
  clock: Clock;
  run: CommandRunner;
  env: NodeJS.ProcessEnv;
  readFile: (path: string) => Promise<string | null>;
}

function toContext(deps: ServerDeps): ProviderContext {
  return { clock: deps.clock, run: deps.run, env: deps.env, readFile: deps.readFile };
}

/** Runs every provider in isolation; a failure in one never hides the others. */
export async function gatherResults(deps: ServerDeps): Promise<ProviderResult[]> {
  const context = toContext(deps);
  return Promise.all(
    getProviders().map(async (provider) => {
      try {
        return await provider.fetch(context);
      } catch (error) {
        return {
          providerId: provider.id,
          providerLabel: provider.label,
          ok: false,
          error: `Erro inesperado no provedor ${provider.label}: ${String(error)}`
        };
      }
    })
  );
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function formatAmount(value: number, unit: QuotaUnit): string {
  switch (unit) {
    case 'percent':
      return `${round(value, 1)}%`;
    case 'usd':
      return `US$ ${value.toFixed(2)}`;
    case 'credits':
      return `${round(value, 1)} créditos`;
    case 'tokens':
      return `${Math.round(value)} tokens`;
    default:
      return String(round(value, 1));
  }
}

function indentNotes(notes: string[], pad: string): string[] {
  return notes.map((note) => `${pad}⚠ ${note}`);
}

// ---------------------------------------------------------------------------
// quanto_resta
// ---------------------------------------------------------------------------

export function buildQuantoResta(deps: ServerDeps, results: ProviderResult[]) {
  const lines: string[] = ['Quanto resta da cota por provedor e janela:', ''];
  const provedores: unknown[] = [];

  for (const result of results) {
    lines.push(`• ${result.providerLabel}`);
    if (!result.ok || !result.snapshot) {
      lines.push(`    (indisponível) ${result.error ?? 'erro desconhecido'}`);
      lines.push('');
      provedores.push({
        providerId: result.providerId,
        providerLabel: result.providerLabel,
        ok: false,
        error: result.error,
        janelas: []
      });
      continue;
    }

    const janelas = result.snapshot.windows.map((window) =>
      analyzeRemaining(window, result.snapshot!, deps.clock)
    );

    for (const view of janelas) {
      if (view.unlimited || view.limit === null || view.remaining === null) {
        lines.push(`    ${view.windowLabel}: cota ilimitada (usado ${formatAmount(view.used, view.unit)})`);
      } else {
        const usedPct = view.usedPercent === null ? '' : ` — ${round(view.usedPercent, 1)}% usado`;
        lines.push(
          `    ${view.windowLabel}: resta ${formatAmount(view.remaining, view.unit)} de ${formatAmount(view.limit, view.unit)}${usedPct}`
        );
      }
      lines.push(`        Reset: ${view.resetAtLocal} (em ${view.timeToReset})`);
      lines.push(`        Idade dos dados: ${view.dataAge}`);
      lines.push(...indentNotes(view.notes, '        '));
    }
    lines.push('');

    provedores.push({
      providerId: result.providerId,
      providerLabel: result.providerLabel,
      ok: true,
      janelas
    });
  }

  return {
    text: lines.join('\n').trimEnd(),
    structured: {
      ferramenta: 'quanto_resta',
      geradoEm: deps.clock.now().toISOString(),
      provedores
    }
  };
}

// ---------------------------------------------------------------------------
// posso_gastar_hoje
// ---------------------------------------------------------------------------

export function buildPossoGastarHoje(
  deps: ServerDeps,
  results: ProviderResult[],
  planned?: PlannedDaysInput
) {
  const lines: string[] = ['Orçamento ideal para hoje até o reset:', ''];
  const provedores: unknown[] = [];

  for (const result of results) {
    lines.push(`• ${result.providerLabel}`);
    if (!result.ok || !result.snapshot) {
      lines.push(`    (indisponível) ${result.error ?? 'erro desconhecido'}`);
      lines.push('');
      provedores.push({
        providerId: result.providerId,
        providerLabel: result.providerLabel,
        ok: false,
        error: result.error,
        janelas: []
      });
      continue;
    }

    const janelas = result.snapshot.windows.map((window) =>
      analyzeBudget(window, result.snapshot!, deps.clock, planned)
    );

    for (const view of janelas) {
      if (view.unlimited || view.remaining === null || view.budgetPerRemainingDay === null) {
        lines.push(`    ${view.windowLabel}: cota ilimitada — sem orçamento a distribuir`);
      } else {
        lines.push(
          `    ${view.windowLabel}: ${formatAmount(view.budgetPerRemainingDay, view.unit)}/dia ` +
            `(resta ${formatAmount(view.remaining, view.unit)} em ${view.daysRemaining} dia(s) até o reset)`
        );
        if (view.plannedUsageDays !== null && view.budgetPerPlannedDay !== null) {
          lines.push(
            `        Com ${view.plannedUsageDays} dia(s) de trabalho planejado(s): ` +
              `${formatAmount(view.budgetPerPlannedDay, view.unit)}/dia`
          );
        }
      }
      lines.push(`        Reset: ${view.resetAtLocal} (em ${view.timeToReset})`);
      lines.push(`        Idade dos dados: ${view.dataAge}`);
      lines.push(...indentNotes(view.notes, '        '));
    }
    lines.push('');

    provedores.push({
      providerId: result.providerId,
      providerLabel: result.providerLabel,
      ok: true,
      janelas
    });
  }

  return {
    text: lines.join('\n').trimEnd(),
    structured: {
      ferramenta: 'posso_gastar_hoje',
      geradoEm: deps.clock.now().toISOString(),
      planejamento: planned ?? null,
      provedores
    }
  };
}

// ---------------------------------------------------------------------------
// vai_sobrar
// ---------------------------------------------------------------------------

export function buildVaiSobrar(deps: ServerDeps, results: ProviderResult[]) {
  const lines: string[] = ['Projeção de sobra ou esgotamento no ritmo atual:', ''];
  const provedores: unknown[] = [];

  for (const result of results) {
    lines.push(`• ${result.providerLabel}`);
    if (!result.ok || !result.snapshot) {
      lines.push(`    (indisponível) ${result.error ?? 'erro desconhecido'}`);
      lines.push('');
      provedores.push({
        providerId: result.providerId,
        providerLabel: result.providerLabel,
        ok: false,
        error: result.error,
        janelas: []
      });
      continue;
    }

    const janelas = result.snapshot.windows.map((window) =>
      analyzeProjection(window, result.snapshot!, deps.clock)
    );

    for (const view of janelas) {
      if (!view.hasEnoughData) {
        lines.push(`    ${view.windowLabel}: dados insuficientes — ${view.reason}`);
      } else if (view.estimatedExhaustionAt) {
        lines.push(
          `    ${view.windowLabel}: deve ESGOTAR antes do reset, por volta de ${view.estimatedExhaustionAtLocal}`
        );
      } else {
        const leftover = view.projectedLeftover ?? 0;
        lines.push(
          `    ${view.windowLabel}: deve SOBRAR ~${formatAmount(leftover, view.unit)} no reset` +
            (view.projectedLeftoverPercent !== null ? ` (~${round(view.projectedLeftoverPercent, 1)}% do limite)` : '')
        );
        if (view.willExpireUnused) {
          lines.push('        ⚠ A cota provavelmente vai expirar sem uso — considere usar mais.');
        }
      }
      if (view.hasEnoughData) {
        lines.push(`        Ritmo: ${formatAmount(view.pacePerDay ?? 0, view.unit)}/dia · status: ${view.safetyStatus}`);
        for (const assumption of view.assumptions) {
          lines.push(`        Premissa: ${assumption}`);
        }
      }
      lines.push(`        Reset: ${view.resetAtLocal} (em ${view.timeToReset})`);
      lines.push(`        Idade dos dados: ${view.dataAge}`);
      lines.push(...indentNotes(view.notes, '        '));
    }
    lines.push('');

    provedores.push({
      providerId: result.providerId,
      providerLabel: result.providerLabel,
      ok: true,
      janelas
    });
  }

  return {
    text: lines.join('\n').trimEnd(),
    structured: {
      ferramenta: 'vai_sobrar',
      geradoEm: deps.clock.now().toISOString(),
      provedores
    }
  };
}
