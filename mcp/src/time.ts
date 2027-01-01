import type { ISODateString } from '@/types/token-tracker';

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export function msBetween(from: Date, to: Date): number {
  return to.getTime() - from.getTime();
}

export function hoursBetween(from: Date, to: Date): number {
  return msBetween(from, to) / HOUR_MS;
}

/**
 * Whole 24h periods left until `to`, rounded up, never below zero. Used to spread
 * remaining quota across the days left: with under 24h left this yields 1 day, so
 * the whole remainder becomes today's budget.
 */
export function daysUntilCeil(from: Date, to: Date): number {
  const ms = msBetween(from, to);
  if (ms <= 0) {
    return 0;
  }
  return Math.ceil(ms / DAY_MS);
}

/** Calendar date (YYYY-MM-DD) of an instant in UTC, used to feed the day-based domain helpers. */
export function toUtcIsoDate(date: Date): ISODateString {
  const year = date.getUTCFullYear();
  const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');
  const day = `${date.getUTCDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}` as ISODateString;
}

/**
 * Calendar date (YYYY-MM-DD) of an instant as seen in the given IANA timezone.
 * "Today" for planning is the user's local day, not the UTC day: between 21:00 and
 * midnight in America/Sao_Paulo the UTC date is already tomorrow.
 */
export function toIsoDateInTimeZone(date: Date, timeZone: string): ISODateString {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);
    const pick = (type: string) => parts.find((part) => part.type === type)?.value;
    const year = pick('year');
    const month = pick('month');
    const day = pick('day');
    if (year && month && day) {
      return `${year}-${month}-${day}` as ISODateString;
    }
  } catch {
    // Unknown timezone: fall back to the UTC calendar date below.
  }
  return toUtcIsoDate(date);
}

/** Subtracts whole UTC months, clamping the day of month (handles month-length overflow). */
export function subtractMonthsUtc(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const targetMonth = result.getUTCMonth() - months;
  const anchorDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(targetMonth);
  const daysInTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(anchorDay, daysInTargetMonth));
  return result;
}

/** Renders an instant in the user's timezone, e.g. "31/12/2026 21:00 (America/Sao_Paulo)". */
export function formatInstant(date: Date, timeZone: string, locale = 'pt-BR'): string {
  try {
    const formatted = new Intl.DateTimeFormat(locale, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone
    }).format(date);
    return `${formatted} (${timeZone})`;
  } catch {
    return `${date.toISOString()} (UTC)`;
  }
}

/** Human-readable, approximate duration in Portuguese: "2 d 3 h", "4 h 10 min", "agora". */
export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < 60 * 1000) {
    return 'menos de 1 min';
  }

  const totalMinutes = Math.floor(abs / (60 * 1000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) {
    parts.push(`${days} d`);
  }
  if (hours > 0) {
    parts.push(`${hours} h`);
  }
  if (days === 0 && minutes > 0) {
    parts.push(`${minutes} min`);
  }

  return parts.join(' ') || `${minutes} min`;
}

export function formatAge(ms: number): string {
  if (ms < 0) {
    return 'no futuro';
  }
  return `${formatDuration(ms)} atrás`;
}
