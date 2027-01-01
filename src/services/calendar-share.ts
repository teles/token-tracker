import type { AppLanguage } from '@/types/app-settings';
import type {
  CalendarDayModel,
  ISODateString,
  SafetyStatus
} from '@/types/token-tracker';
import { addDays } from '@/utils/date';

export const CALENDAR_SHARE_SCHEMA_VERSION = 1 as const;

export interface CalendarShareSummary {
  consumedPercent: number;
  remainingPercent: number;
  plannedUsageDays: number;
  safeDailyBudgetPlannedDays: number;
  estimatedExhaustionDate: ISODateString | null;
  safetyStatus: SafetyStatus;
}

export interface CalendarSharePayload {
  schemaVersion: typeof CALENDAR_SHARE_SCHEMA_VERSION;
  generatedAt: string;
  language: AppLanguage;
  accountName: string;
  cycleStart: ISODateString;
  resetDate: ISODateString;
  measurementDate: ISODateString;
  monthLabel: string;
  summary: CalendarShareSummary;
  days: CalendarDayModel[];
}

type CompactDayTuple = [flags: number, pastIntensity: number, dayNumber: number, weekdayIndex: number];

interface CalendarSharePayloadCompactV1 {
  v: typeof CALENDAR_SHARE_SCHEMA_VERSION;
  g: string;
  l: AppLanguage;
  a: string;
  cs: ISODateString;
  rd: ISODateString;
  md: ISODateString;
  ml: string;
  gs: ISODateString;
  s: [
    consumedPercent: number,
    remainingPercent: number,
    plannedUsageDays: number,
    safeDailyBudgetPlannedDays: number,
    estimatedExhaustionDate: ISODateString | '',
    safetyStatus: SafetyStatus
  ];
  d: CompactDayTuple[];
}

interface CreateCalendarSharePayloadInput {
  language: AppLanguage;
  accountName: string;
  cycleStart: ISODateString;
  resetDate: ISODateString;
  measurementDate: ISODateString;
  monthLabel: string;
  summary: CalendarShareSummary;
  days: CalendarDayModel[];
}

const SHARE_SAFETY_LABEL: Record<AppLanguage, Record<SafetyStatus, string>> = {
  'en-US': {
    safe: 'Safe',
    attention: 'Attention',
    risk: 'Risk'
  },
  'pt-BR': {
    safe: 'Seguro',
    attention: 'Atenção',
    risk: 'Risco'
  }
};

const WEEKDAY_LABELS: Record<AppLanguage, string[]> = {
  'en-US': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  'pt-BR': ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom']
};

const SHARE_COPY: Record<AppLanguage, {
  title: string;
  subtitle: string;
  consumed: string;
  remaining: string;
  safety: string;
  plannedOn: string;
  safeDaily: string;
  projection: string;
  measuredOn: string;
  notProjected: string;
}> = {
  'en-US': {
    title: 'Token Tracker Calendar Snapshot',
    subtitle: 'Shared without backend (local snapshot URL)',
    consumed: 'Consumed',
    remaining: 'Remaining',
    safety: 'Status',
    plannedOn: 'Planned ON days',
    safeDaily: 'Safe ON-day budget',
    projection: 'Estimated exhaustion',
    measuredOn: 'Measurement date',
    notProjected: 'Not projected'
  },
  'pt-BR': {
    title: 'Snapshot do Calendário Token Tracker',
    subtitle: 'Compartilhado sem backend (URL com snapshot local)',
    consumed: 'Consumido',
    remaining: 'Restante',
    safety: 'Status',
    plannedOn: 'Dias ON planejados',
    safeDaily: 'Orçamento seguro por dia ON',
    projection: 'Exaustão estimada',
    measuredOn: 'Data da medição',
    notProjected: 'Sem projeção'
  }
};

const DAY_FLAG_CURRENT_MONTH = 1 << 0;
const DAY_FLAG_IN_CYCLE = 1 << 1;
const DAY_FLAG_PAST = 1 << 2;
const DAY_FLAG_FUTURE = 1 << 3;
const DAY_FLAG_TODAY = 1 << 4;
const DAY_FLAG_MEASUREMENT = 1 << 5;
const DAY_FLAG_HAS_NOTE = 1 << 6;
const DAY_FLAG_ESTIMATED = 1 << 7;
const DAY_FLAG_PLANNING_ON = 1 << 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function isIsoDate(value: unknown): value is ISODateString {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isSafetyStatus(value: unknown): value is SafetyStatus {
  return value === 'safe' || value === 'attention' || value === 'risk';
}

function isValidLanguage(value: unknown): value is AppLanguage {
  return value === 'en-US' || value === 'pt-BR';
}

function isCalendarDayModelCandidate(value: unknown): value is CalendarDayModel {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isIsoDate(value.date) &&
    typeof value.dayNumber === 'number' &&
    typeof value.weekdayIndex === 'number' &&
    typeof value.isCurrentMonth === 'boolean' &&
    typeof value.isInCycle === 'boolean' &&
    typeof value.isPast === 'boolean' &&
    typeof value.isFuture === 'boolean' &&
    typeof value.isToday === 'boolean' &&
    typeof value.isMeasurementDay === 'boolean' &&
    typeof value.hasNote === 'boolean' &&
    typeof value.hasEstimatedUsage === 'boolean' &&
    typeof value.pastIntensity === 'number' &&
    (value.planningState === 'on' || value.planningState === 'off')
  );
}

function bytesToBinary(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let output = '';

  for (let index = 0; index < bytes.length; index += chunkSize) {
    output += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return output;
}

function binaryToBytes(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function encodeBase64(binary: string): string {
  if (typeof globalThis.btoa === 'function') {
    return globalThis.btoa(binary);
  }

  return Buffer.from(binary, 'binary').toString('base64');
}

function decodeBase64(base64: string): string {
  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(base64);
  }

  return Buffer.from(base64, 'base64').toString('binary');
}

function toBase64Url(base64: string): string {
  return base64
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(base64url: string): string {
  const base64 = base64url
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padding = base64.length % 4;

  if (padding === 0) {
    return base64;
  }

  return `${base64}${'='.repeat(4 - padding)}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded)
    ? `${rounded}%`
    : `${rounded.toFixed(1)}%`;
}

function toDailyBudget(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded)
    ? `${rounded}%`
    : `${rounded.toFixed(1)}%`;
}

function dayFill(day: CalendarDayModel): string {
  if (!day.isInCycle) {
    return '#0f172a';
  }

  if (day.isFuture) {
    return day.planningState === 'on'
      ? '#14532d'
      : '#334155';
  }

  if (!day.isPast) {
    return '#1e293b';
  }

  switch (day.pastIntensity) {
    case 4:
      return '#0891b2';
    case 3:
      return '#0e7490';
    case 2:
      return '#155e75';
    case 1:
      return '#164e63';
    default:
      return '#1f2937';
  }
}

function dayStroke(day: CalendarDayModel): { color: string; width: number } {
  if (day.isMeasurementDay) {
    return { color: '#67e8f9', width: 2.5 };
  }

  if (day.isToday) {
    return { color: '#f8fafc', width: 2 };
  }

  if (day.hasEstimatedUsage) {
    return { color: '#7dd3fc', width: 1.5 };
  }

  return { color: '#334155', width: 1 };
}

function encodeDayFlags(day: CalendarDayModel): number {
  let flags = 0;

  if (day.isCurrentMonth) {
    flags |= DAY_FLAG_CURRENT_MONTH;
  }
  if (day.isInCycle) {
    flags |= DAY_FLAG_IN_CYCLE;
  }
  if (day.isPast) {
    flags |= DAY_FLAG_PAST;
  }
  if (day.isFuture) {
    flags |= DAY_FLAG_FUTURE;
  }
  if (day.isToday) {
    flags |= DAY_FLAG_TODAY;
  }
  if (day.isMeasurementDay) {
    flags |= DAY_FLAG_MEASUREMENT;
  }
  if (day.hasNote) {
    flags |= DAY_FLAG_HAS_NOTE;
  }
  if (day.hasEstimatedUsage) {
    flags |= DAY_FLAG_ESTIMATED;
  }
  if (day.planningState === 'on') {
    flags |= DAY_FLAG_PLANNING_ON;
  }

  return flags;
}

function decodeFlag(flags: number, bit: number): boolean {
  return (flags & bit) === bit;
}

function decodeDayTuple(date: ISODateString, tuple: CompactDayTuple): CalendarDayModel {
  const [flags, pastIntensity, dayNumber, weekdayIndex] = tuple;

  return {
    date,
    dayNumber,
    weekdayIndex,
    isCurrentMonth: decodeFlag(flags, DAY_FLAG_CURRENT_MONTH),
    isInCycle: decodeFlag(flags, DAY_FLAG_IN_CYCLE),
    isPast: decodeFlag(flags, DAY_FLAG_PAST),
    isFuture: decodeFlag(flags, DAY_FLAG_FUTURE),
    isToday: decodeFlag(flags, DAY_FLAG_TODAY),
    isMeasurementDay: decodeFlag(flags, DAY_FLAG_MEASUREMENT),
    hasNote: decodeFlag(flags, DAY_FLAG_HAS_NOTE),
    hasEstimatedUsage: decodeFlag(flags, DAY_FLAG_ESTIMATED),
    pastIntensity: Math.max(0, Math.min(4, Math.round(pastIntensity))) as 0 | 1 | 2 | 3 | 4,
    planningState: decodeFlag(flags, DAY_FLAG_PLANNING_ON) ? 'on' : 'off'
  };
}

function toCompactPayload(payload: CalendarSharePayload): CalendarSharePayloadCompactV1 {
  const gridStart = payload.days[0]?.date ?? payload.cycleStart;

  return {
    v: CALENDAR_SHARE_SCHEMA_VERSION,
    g: payload.generatedAt,
    l: payload.language,
    a: payload.accountName,
    cs: payload.cycleStart,
    rd: payload.resetDate,
    md: payload.measurementDate,
    ml: payload.monthLabel,
    gs: gridStart,
    s: [
      payload.summary.consumedPercent,
      payload.summary.remainingPercent,
      payload.summary.plannedUsageDays,
      payload.summary.safeDailyBudgetPlannedDays,
      payload.summary.estimatedExhaustionDate ?? '',
      payload.summary.safetyStatus
    ],
    d: payload.days.map((day) => [
      encodeDayFlags(day),
      day.pastIntensity,
      day.dayNumber,
      day.weekdayIndex
    ])
  };
}

export function createCalendarSharePayload(input: CreateCalendarSharePayloadInput): CalendarSharePayload {
  return {
    schemaVersion: CALENDAR_SHARE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    language: input.language,
    accountName: input.accountName,
    cycleStart: input.cycleStart,
    resetDate: input.resetDate,
    measurementDate: input.measurementDate,
    monthLabel: input.monthLabel,
    summary: {
      consumedPercent: input.summary.consumedPercent,
      remainingPercent: input.summary.remainingPercent,
      plannedUsageDays: input.summary.plannedUsageDays,
      safeDailyBudgetPlannedDays: input.summary.safeDailyBudgetPlannedDays,
      estimatedExhaustionDate: input.summary.estimatedExhaustionDate,
      safetyStatus: input.summary.safetyStatus
    },
    days: input.days.map((day) => ({ ...day }))
  };
}

export function encodeCalendarSharePayload(payload: CalendarSharePayload): string {
  const compactPayload = toCompactPayload(payload);
  const json = JSON.stringify(compactPayload);
  const bytes = new TextEncoder().encode(json);
  const base64 = encodeBase64(bytesToBinary(bytes));

  return toBase64Url(base64);
}

function isCalendarSharePayload(value: unknown): value is CalendarSharePayload {
  if (!isRecord(value)) {
    return false;
  }

  if (value.schemaVersion !== CALENDAR_SHARE_SCHEMA_VERSION) {
    return false;
  }

  if (
    typeof value.generatedAt !== 'string' ||
    !isValidLanguage(value.language) ||
    typeof value.accountName !== 'string' ||
    !isIsoDate(value.cycleStart) ||
    !isIsoDate(value.resetDate) ||
    !isIsoDate(value.measurementDate) ||
    typeof value.monthLabel !== 'string'
  ) {
    return false;
  }

  if (!isRecord(value.summary)) {
    return false;
  }

  if (
    typeof value.summary.consumedPercent !== 'number' ||
    typeof value.summary.remainingPercent !== 'number' ||
    typeof value.summary.plannedUsageDays !== 'number' ||
    typeof value.summary.safeDailyBudgetPlannedDays !== 'number' ||
    (value.summary.estimatedExhaustionDate !== null && !isIsoDate(value.summary.estimatedExhaustionDate)) ||
    !isSafetyStatus(value.summary.safetyStatus)
  ) {
    return false;
  }

  if (!Array.isArray(value.days)) {
    return false;
  }

  return value.days.every((entry) => isCalendarDayModelCandidate(entry));
}

function isCompactDayTuple(value: unknown): value is CompactDayTuple {
  if (!Array.isArray(value) || value.length !== 4) {
    return false;
  }

  const [flags, pastIntensity, dayNumber, weekdayIndex] = value;

  return (
    typeof flags === 'number' &&
    Number.isFinite(flags) &&
    Number.isInteger(flags) &&
    flags >= 0 &&
    flags <= 1023 &&
    typeof pastIntensity === 'number' &&
    Number.isFinite(pastIntensity) &&
    typeof dayNumber === 'number' &&
    Number.isFinite(dayNumber) &&
    Number.isInteger(dayNumber) &&
    dayNumber >= 1 &&
    dayNumber <= 31 &&
    typeof weekdayIndex === 'number' &&
    Number.isFinite(weekdayIndex) &&
    Number.isInteger(weekdayIndex) &&
    weekdayIndex >= 0 &&
    weekdayIndex <= 6
  );
}

function isCompactCalendarSharePayload(value: unknown): value is CalendarSharePayloadCompactV1 {
  if (!isRecord(value)) {
    return false;
  }

  if (
    value.v !== CALENDAR_SHARE_SCHEMA_VERSION ||
    typeof value.g !== 'string' ||
    !isValidLanguage(value.l) ||
    typeof value.a !== 'string' ||
    !isIsoDate(value.cs) ||
    !isIsoDate(value.rd) ||
    !isIsoDate(value.md) ||
    typeof value.ml !== 'string' ||
    !isIsoDate(value.gs) ||
    !Array.isArray(value.s) ||
    value.s.length !== 6 ||
    !Array.isArray(value.d)
  ) {
    return false;
  }

  const [consumedPercent, remainingPercent, plannedUsageDays, safeDailyBudget, estimatedExhaustionDate, safetyStatus] = value.s;

  if (
    typeof consumedPercent !== 'number' ||
    !Number.isFinite(consumedPercent) ||
    typeof remainingPercent !== 'number' ||
    !Number.isFinite(remainingPercent) ||
    typeof plannedUsageDays !== 'number' ||
    !Number.isFinite(plannedUsageDays) ||
    typeof safeDailyBudget !== 'number' ||
    !Number.isFinite(safeDailyBudget) ||
    typeof estimatedExhaustionDate !== 'string' ||
    (estimatedExhaustionDate.length > 0 && !isIsoDate(estimatedExhaustionDate)) ||
    !isSafetyStatus(safetyStatus)
  ) {
    return false;
  }

  return value.d.every((entry) => isCompactDayTuple(entry));
}

function fromCompactPayload(value: CalendarSharePayloadCompactV1): CalendarSharePayload {
  const exhaustionDate = value.s[4];

  return {
    schemaVersion: CALENDAR_SHARE_SCHEMA_VERSION,
    generatedAt: value.g,
    language: value.l,
    accountName: value.a,
    cycleStart: value.cs,
    resetDate: value.rd,
    measurementDate: value.md,
    monthLabel: value.ml,
    summary: {
      consumedPercent: value.s[0],
      remainingPercent: value.s[1],
      plannedUsageDays: value.s[2],
      safeDailyBudgetPlannedDays: value.s[3],
      estimatedExhaustionDate: exhaustionDate === '' ? null : exhaustionDate,
      safetyStatus: value.s[5]
    },
    days: value.d.map((tuple, index) => decodeDayTuple(addDays(value.gs, index), tuple))
  };
}

export function decodeCalendarSharePayload(encoded: string): CalendarSharePayload | null {
  if (!encoded || typeof encoded !== 'string' || encoded.length > 40000) {
    return null;
  }

  try {
    const base64 = fromBase64Url(encoded);
    const binary = decodeBase64(base64);
    const bytes = binaryToBytes(binary);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as unknown;

    if (!isCalendarSharePayload(parsed)) {
      if (!isCompactCalendarSharePayload(parsed)) {
        return null;
      }

      return fromCompactPayload(parsed);
    }

    return parsed;
  } catch {
    return null;
  }
}

export function buildCalendarShareUrl(encodedPayload: string, origin: string): string {
  const url = new URL('/share', origin);
  url.hash = `data=${encodedPayload}`;
  return url.toString();
}

export function buildCalendarShareSvg(payload: CalendarSharePayload): string {
  const copy = SHARE_COPY[payload.language] ?? SHARE_COPY['en-US'];
  const weekdayLabels = WEEKDAY_LABELS[payload.language] ?? WEEKDAY_LABELS['en-US'];
  const rows = Math.max(1, Math.ceil(payload.days.length / 7));

  const width = 1200;
  const cellSize = 54;
  const cellGap = 8;
  const gridX = 60;
  const gridY = 272;
  const gridWidth = 7 * cellSize + 6 * cellGap;
  const gridHeight = rows * cellSize + Math.max(0, rows - 1) * cellGap;
  const summaryX = gridX + gridWidth + 48;
  const summaryCardWidth = 370;
  const summaryCardHeight = 82;
  const footerY = gridY + gridHeight + 56;
  const height = Math.max(820, footerY + 80);

  const safetyLabel = SHARE_SAFETY_LABEL[payload.language][payload.summary.safetyStatus];
  const projectionLabel = payload.summary.estimatedExhaustionDate ?? copy.notProjected;
  const backgroundDefs = [
    '<defs>',
    '  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
    '    <stop offset="0%" stop-color="#020617" />',
    '    <stop offset="100%" stop-color="#0f172a" />',
    '  </linearGradient>',
    '</defs>'
  ].join('');

  const weekdaysSvg = weekdayLabels
    .map((label, index) => {
      const x = gridX + index * (cellSize + cellGap) + cellSize / 2;
      return `<text x="${x}" y="248" fill="#94a3b8" font-size="15" text-anchor="middle" font-family="Inter, Segoe UI, sans-serif">${escapeXml(label)}</text>`;
    })
    .join('');

  const daysSvg = payload.days
    .map((day, index) => {
      const row = Math.floor(index / 7);
      const col = index % 7;
      const x = gridX + col * (cellSize + cellGap);
      const y = gridY + row * (cellSize + cellGap);
      const stroke = dayStroke(day);
      const mutedDayText = day.isCurrentMonth ? '#f8fafc' : '#64748b';
      const estimateBadge = day.hasEstimatedUsage
        ? `<circle cx="${x + 44}" cy="${y + 12}" r="3" fill="#7dd3fc" />`
        : '';
      const noteBadge = day.hasNote
        ? `<circle cx="${x + 12}" cy="${y + 42}" r="3" fill="#f59e0b" />`
        : '';
      const weekendShade = !day.isCurrentMonth
        ? '<rect x="0" y="0" width="0" height="0" />'
        : '';

      return [
        `<g transform="translate(${x} ${y})">`,
        `  <rect x="0" y="0" width="${cellSize}" height="${cellSize}" rx="12" fill="${dayFill(day)}" stroke="${stroke.color}" stroke-width="${stroke.width}" />`,
        `  <text x="12" y="22" fill="${mutedDayText}" font-size="15" font-weight="600" font-family="Inter, Segoe UI, sans-serif">${day.dayNumber}</text>`,
        `  ${estimateBadge}`,
        `  ${noteBadge}`,
        `  ${weekendShade}`,
        '</g>'
      ].join('');
    })
    .join('');

  const cards = [
    {
      label: copy.consumed,
      value: toPercent(payload.summary.consumedPercent)
    },
    {
      label: copy.remaining,
      value: toPercent(payload.summary.remainingPercent)
    },
    {
      label: copy.safety,
      value: safetyLabel
    },
    {
      label: copy.plannedOn,
      value: String(payload.summary.plannedUsageDays)
    },
    {
      label: copy.safeDaily,
      value: `${toDailyBudget(payload.summary.safeDailyBudgetPlannedDays)} / day`
    },
    {
      label: copy.projection,
      value: projectionLabel
    }
  ];

  const cardsSvg = cards
    .map((card, index) => {
      const row = Math.floor(index / 2);
      const col = index % 2;
      const cardX = summaryX + col * (summaryCardWidth / 2 + 12);
      const cardY = 268 + row * (summaryCardHeight + 12);
      const cardWidth = summaryCardWidth / 2;

      return [
        `<rect x="${cardX}" y="${cardY}" width="${cardWidth}" height="${summaryCardHeight}" rx="14" fill="#0b1220" stroke="#1e293b" />`,
        `<text x="${cardX + 14}" y="${cardY + 28}" fill="#94a3b8" font-size="13" font-family="Inter, Segoe UI, sans-serif">${escapeXml(card.label)}</text>`,
        `<text x="${cardX + 14}" y="${cardY + 56}" fill="#e2e8f0" font-size="20" font-weight="700" font-family="Inter, Segoe UI, sans-serif">${escapeXml(card.value)}</text>`
      ].join('');
    })
    .join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    backgroundDefs,
    `  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#bg)" />`,
    '  <rect x="24" y="24" width="1152" height="772" rx="22" fill="#020617" opacity="0.55" stroke="#1e293b" />',
    `  <text x="60" y="78" fill="#e2e8f0" font-size="34" font-weight="700" font-family="Inter, Segoe UI, sans-serif">${escapeXml(copy.title)}</text>`,
    `  <text x="60" y="106" fill="#94a3b8" font-size="16" font-family="Inter, Segoe UI, sans-serif">${escapeXml(copy.subtitle)}</text>`,
    `  <text x="60" y="152" fill="#f8fafc" font-size="22" font-weight="600" font-family="Inter, Segoe UI, sans-serif">${escapeXml(payload.accountName)}</text>`,
    `  <text x="60" y="178" fill="#94a3b8" font-size="15" font-family="Inter, Segoe UI, sans-serif">${escapeXml(payload.cycleStart)} -> ${escapeXml(payload.resetDate)} • ${escapeXml(payload.monthLabel)}</text>`,
    `  <text x="60" y="206" fill="#67e8f9" font-size="14" font-family="Inter, Segoe UI, sans-serif">${escapeXml(copy.measuredOn)}: ${escapeXml(payload.measurementDate)}</text>`,
    weekdaysSvg,
    daysSvg,
    cardsSvg,
    `  <text x="60" y="${footerY}" fill="#64748b" font-size="13" font-family="Inter, Segoe UI, sans-serif">Generated at ${escapeXml(payload.generatedAt)}</text>`,
    '</svg>'
  ].join('');
}

export function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
