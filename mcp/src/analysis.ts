import {
  calculateBudgetPerPlannedDay,
  calculateBudgetPerRemainingDay,
  calculateCurrentPace,
  calculateRemainingQuota
} from '@/domain/quota';
import { projectionStrategies, projectExhaustionDate } from '@/domain/projection';
import { classifySafetyStatus } from '@/domain/safety';
import { summarizePlanningStates } from '@/domain/planning';
import { eachDayInclusive, isWeekend } from '@/utils/date';
import type { ISODateString, PlanningMap, SafetyStatus } from '@/types/token-tracker';
import type { Clock } from './clock';
import {
  DAY_MS,
  daysUntilCeil,
  formatAge,
  formatDuration,
  formatInstant,
  msBetween,
  toIsoDateInTimeZone,
  toUtcIsoDate
} from './time';
import type { ProviderSnapshot, QuotaUnit, UsageWindow } from './providers/types';

export interface WindowCommon {
  providerId: string;
  providerLabel: string;
  windowId: string;
  windowLabel: string;
  unit: QuotaUnit;
  unlimited: boolean;
  tokenBasedBilling: boolean;
  resetAt: string;
  resetAtLocal: string;
  timeToResetMs: number;
  timeToReset: string;
  dataCapturedAt: string;
  dataAgeMs: number;
  dataAge: string;
  notes: string[];
}

export interface RemainingView extends WindowCommon {
  used: number;
  limit: number | null;
  remaining: number | null;
  usedPercent: number | null;
}

export interface BudgetView extends WindowCommon {
  remaining: number | null;
  daysRemaining: number;
  budgetPerRemainingDay: number | null;
  plannedUsageDays: number | null;
  budgetPerPlannedDay: number | null;
}

export interface ProjectionView extends WindowCommon {
  remaining: number | null;
  hasEnoughData: boolean;
  reason?: string;
  pacePerDay: number | null;
  projectedLeftover: number | null;
  projectedLeftoverPercent: number | null;
  estimatedExhaustionAt: string | null;
  estimatedExhaustionAtLocal: string | null;
  willExpireUnused: boolean;
  safetyStatus: SafetyStatus | null;
  assumptions: string[];
}

function buildCommon(window: UsageWindow, snapshot: ProviderSnapshot, clock: Clock): WindowCommon {
  const now = clock.now();
  const timeZone = clock.timeZone();
  const resetDate = new Date(window.resetAt);
  const capturedAt = new Date(snapshot.dataCapturedAt);
  const timeToResetMs = msBetween(now, resetDate);

  return {
    providerId: snapshot.providerId,
    providerLabel: snapshot.providerLabel,
    windowId: window.id,
    windowLabel: window.label,
    unit: window.unit,
    unlimited: window.unlimited,
    tokenBasedBilling: window.tokenBasedBilling,
    resetAt: window.resetAt,
    resetAtLocal: formatInstant(resetDate, timeZone),
    timeToResetMs,
    timeToReset: timeToResetMs > 0 ? formatDuration(timeToResetMs) : 'janela já resetou',
    dataCapturedAt: snapshot.dataCapturedAt,
    dataAgeMs: msBetween(capturedAt, now),
    dataAge: formatAge(msBetween(capturedAt, now)),
    notes: [...window.notes]
  };
}

function usedPercentOf(window: UsageWindow): number | null {
  if (window.unlimited || window.limit === null || window.limit <= 0) {
    return null;
  }
  return (window.used / window.limit) * 100;
}

export function analyzeRemaining(
  window: UsageWindow,
  snapshot: ProviderSnapshot,
  clock: Clock
): RemainingView {
  const common = buildCommon(window, snapshot, clock);
  const remaining =
    window.unlimited || window.limit === null
      ? window.remaining
      : calculateRemainingQuota(window.used, window.limit);

  return {
    ...common,
    used: window.used,
    limit: window.limit,
    remaining,
    usedPercent: usedPercentOf(window)
  };
}

export interface PlannedDaysInput {
  /** Explicit calendar dates (YYYY-MM-DD) the user plans to work. */
  dates?: string[];
  /** When true, count Monday–Friday until reset as working days. */
  weekdaysOnly?: boolean;
}

function countPlannedUsageDays(
  input: PlannedDaysInput,
  todayIso: ISODateString,
  resetIso: ISODateString
): number | null {
  const futureDates = eachDayInclusive(todayIso, resetIso);
  if (futureDates.length === 0) {
    return null;
  }

  const planning: PlanningMap = {};

  if (input.dates && input.dates.length > 0) {
    const inRange = new Set(futureDates);
    for (const date of input.dates) {
      if (inRange.has(date as ISODateString)) {
        planning[date as ISODateString] = 'on';
      }
    }
  } else if (input.weekdaysOnly) {
    for (const date of futureDates) {
      if (!isWeekend(date)) {
        planning[date] = 'on';
      }
    }
  } else {
    return null;
  }

  return summarizePlanningStates(planning, futureDates).plannedUsageDays;
}

export function analyzeBudget(
  window: UsageWindow,
  snapshot: ProviderSnapshot,
  clock: Clock,
  planned?: PlannedDaysInput
): BudgetView {
  const common = buildCommon(window, snapshot, clock);
  const now = clock.now();
  const resetDate = new Date(window.resetAt);
  const remaining =
    window.unlimited || window.limit === null
      ? window.remaining
      : calculateRemainingQuota(window.used, window.limit);

  const daysRemaining = daysUntilCeil(now, resetDate);

  const budgetPerRemainingDay =
    window.unlimited || remaining === null
      ? null
      : calculateBudgetPerRemainingDay(remaining, daysRemaining);

  let plannedUsageDays: number | null = null;
  let budgetPerPlannedDay: number | null = null;

  if (planned && !window.unlimited && remaining !== null) {
    const timeZone = clock.timeZone();
    const todayIso = toIsoDateInTimeZone(now, timeZone);
    const resetIso = toIsoDateInTimeZone(resetDate, timeZone);
    plannedUsageDays = countPlannedUsageDays(planned, todayIso, resetIso);
    if (plannedUsageDays !== null) {
      budgetPerPlannedDay = calculateBudgetPerPlannedDay(remaining, plannedUsageDays);
    }
  }

  return {
    ...common,
    remaining,
    daysRemaining,
    budgetPerRemainingDay,
    plannedUsageDays,
    budgetPerPlannedDay
  };
}

export function analyzeProjection(
  window: UsageWindow,
  snapshot: ProviderSnapshot,
  clock: Clock
): ProjectionView {
  const common = buildCommon(window, snapshot, clock);
  const now = clock.now();
  const resetDate = new Date(window.resetAt);
  const assumptions: string[] = [];

  const base: ProjectionView = {
    ...common,
    remaining: window.remaining,
    hasEnoughData: false,
    pacePerDay: null,
    projectedLeftover: null,
    projectedLeftoverPercent: null,
    estimatedExhaustionAt: null,
    estimatedExhaustionAtLocal: null,
    willExpireUnused: false,
    safetyStatus: null,
    assumptions
  };

  if (window.unlimited || window.limit === null) {
    return { ...base, reason: 'Cota ilimitada: não há sobra a projetar.' };
  }

  if (window.limit <= 0) {
    return { ...base, remaining: 0, reason: 'Sem cota nesta janela (limite zero): nada a projetar.' };
  }

  if (window.windowStart === null) {
    return { ...base, reason: 'Início da janela desconhecido: não é possível estimar o ritmo.' };
  }

  const windowStart = new Date(window.windowStart);
  const elapsedMs = msBetween(windowStart, now);
  const windowLengthMs = msBetween(windowStart, resetDate);
  const remaining = calculateRemainingQuota(window.used, window.limit);

  if (elapsedMs <= 0 || windowLengthMs <= 0) {
    return { ...base, remaining, reason: 'A janela ainda não começou de forma mensurável.' };
  }

  const elapsedFraction = elapsedMs / windowLengthMs;
  if (window.used <= 0) {
    return {
      ...base,
      remaining,
      reason: 'Nenhum consumo registrado ainda nesta janela: ritmo indeterminado.'
    };
  }
  if (elapsedFraction < 0.05) {
    return {
      ...base,
      remaining,
      reason: 'Janela muito no início (<5% decorrido): dados insuficientes para projetar com segurança.'
    };
  }

  const elapsedDays = elapsedMs / DAY_MS;
  const pacePerDay = calculateCurrentPace(window.used, elapsedDays);
  const pacePerMs = window.used / elapsedMs;
  const timeToResetMs = Math.max(0, msBetween(now, resetDate));

  const projectedAdditionalUse = pacePerMs * timeToResetMs;
  const projectedTotalUse = window.used + projectedAdditionalUse;
  const projectedLeftover = window.limit - projectedTotalUse;
  const projectedLeftoverPercent = window.limit > 0 ? (projectedLeftover / window.limit) * 100 : null;

  let estimatedExhaustionAt: string | null = null;
  if (pacePerMs > 0 && projectedTotalUse >= window.limit) {
    estimatedExhaustionAt = new Date(now.getTime() + remaining / pacePerMs).toISOString();
  }

  const safeDailyBudgetAllDays = calculateBudgetPerRemainingDay(remaining, daysUntilCeil(now, resetDate));

  const exhaustionIsoDate = projectExhaustionDate(
    {
      measurementDate: toUtcIsoDate(now),
      resetDate: toUtcIsoDate(resetDate),
      remainingPercent: remaining,
      currentPacePerDay: pacePerDay
    },
    projectionStrategies.linear
  );

  const safetyStatus = classifySafetyStatus({
    estimatedExhaustionDate: exhaustionIsoDate,
    resetDate: toUtcIsoDate(resetDate),
    currentPacePerDay: pacePerDay,
    safeDailyBudgetAllDays
  });

  assumptions.push('Ritmo constante igual à média observada na janela atual.');
  assumptions.push(`Baseado em ${formatDuration(elapsedMs)} decorridos (${(elapsedFraction * 100).toFixed(0)}% da janela).`);

  const willExpireUnused = estimatedExhaustionAt === null && projectedLeftover > 0;

  return {
    ...base,
    remaining,
    hasEnoughData: true,
    pacePerDay,
    projectedLeftover,
    projectedLeftoverPercent,
    estimatedExhaustionAt,
    estimatedExhaustionAtLocal: estimatedExhaustionAt
      ? formatInstant(new Date(estimatedExhaustionAt), clock.timeZone())
      : null,
    willExpireUnused,
    safetyStatus,
    assumptions
  };
}
