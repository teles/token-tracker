import type { ISODateString } from '@/types/token-tracker';

const DAILY_REMINDER_STORAGE_KEY = 'token-tracker:daily-reminder:v1';
const REMINDER_TIME_PATTERN = /^(?:[01]\d|2[0-3]):(?:00|30)$/;
const DEFAULT_DAILY_REMINDER_TIME = '09:00';

export type DailyReminderTime = `${number}${number}:${number}${number}`;

interface DailyReminderState {
  promptedDateByAccount: Record<string, ISODateString>;
  capturedDateByAccount: Record<string, ISODateString>;
  enabledByAccount: Record<string, boolean>;
  reminderTimeByAccount: Record<string, DailyReminderTime>;
  reminderTimezoneByAccount: Record<string, string>;
}

interface DailyReminderEligibilityInput {
  accountId: string;
  date: ISODateString;
  wasFutureUsagePlanned: boolean;
  hasMeasurementForDate: boolean;
}

interface DailyReminderNotificationInput {
  title: string;
  body: string;
  accountId: string;
  accountName: string;
  date: ISODateString;
  url: string;
}

function createEmptyDailyReminderState(): DailyReminderState {
  return {
    promptedDateByAccount: {},
    capturedDateByAccount: {},
    enabledByAccount: {},
    reminderTimeByAccount: {},
    reminderTimezoneByAccount: {}
  };
}

function toBooleanRecord(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(([, candidate]) => typeof candidate === 'boolean')
  ) as Record<string, boolean>;
}

function isReminderEnabledInState(state: DailyReminderState, accountId: string): boolean {
  return state.enabledByAccount[accountId] !== false;
}

function toReminderTimeRecord(value: unknown): Record<string, DailyReminderTime> {
  if (!value || typeof value !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      ([, candidate]) => typeof candidate === 'string' && REMINDER_TIME_PATTERN.test(candidate)
    )
  ) as Record<string, DailyReminderTime>;
}

function toTimezoneRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      ([, candidate]) => typeof candidate === 'string' && candidate.trim().length > 0
    )
  ) as Record<string, string>;
}

function getDefaultTimezone(): string {
  if (typeof Intl === 'undefined' || typeof Intl.DateTimeFormat !== 'function') {
    return 'UTC';
  }

  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function getReminderTimeInState(state: DailyReminderState, accountId: string): DailyReminderTime {
  return state.reminderTimeByAccount[accountId] ?? DEFAULT_DAILY_REMINDER_TIME;
}

function getStorage(): Storage | null {
  if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
    return null;
  }

  return globalThis.localStorage;
}

function loadDailyReminderState(): DailyReminderState {
  const storage = getStorage();

  if (!storage) {
    return createEmptyDailyReminderState();
  }

  const raw = storage.getItem(DAILY_REMINDER_STORAGE_KEY);

  if (!raw) {
    return createEmptyDailyReminderState();
  }

  try {
    const parsed = JSON.parse(raw) as Partial<DailyReminderState>;

    return {
      promptedDateByAccount:
        parsed.promptedDateByAccount && typeof parsed.promptedDateByAccount === 'object'
          ? parsed.promptedDateByAccount as Record<string, ISODateString>
          : {},
      capturedDateByAccount:
        parsed.capturedDateByAccount && typeof parsed.capturedDateByAccount === 'object'
          ? parsed.capturedDateByAccount as Record<string, ISODateString>
          : {},
      enabledByAccount: toBooleanRecord(parsed.enabledByAccount),
      reminderTimeByAccount: toReminderTimeRecord(parsed.reminderTimeByAccount),
      reminderTimezoneByAccount: toTimezoneRecord(parsed.reminderTimezoneByAccount)
    };
  } catch {
    return createEmptyDailyReminderState();
  }
}

function saveDailyReminderState(state: DailyReminderState): void {
  const storage = getStorage();

  if (!storage) {
    return;
  }

  storage.setItem(DAILY_REMINDER_STORAGE_KEY, JSON.stringify(state));
}

export function shouldOpenDailyReminder(input: DailyReminderEligibilityInput): boolean {
  if (!input.wasFutureUsagePlanned || input.hasMeasurementForDate) {
    return false;
  }

  const state = loadDailyReminderState();

  if (!isReminderEnabledInState(state, input.accountId)) {
    return false;
  }

  const promptedDate = state.promptedDateByAccount[input.accountId];
  const capturedDate = state.capturedDateByAccount[input.accountId];

  if (capturedDate === input.date) {
    return false;
  }

  return promptedDate !== input.date;
}

export function markDailyReminderPrompted(accountId: string, date: ISODateString): void {
  const state = loadDailyReminderState();
  state.promptedDateByAccount[accountId] = date;
  saveDailyReminderState(state);
}

export function markDailyReminderCaptured(accountId: string, date: ISODateString): void {
  const state = loadDailyReminderState();
  state.capturedDateByAccount[accountId] = date;
  state.promptedDateByAccount[accountId] = date;
  saveDailyReminderState(state);
}

export function isDailyReminderEnabled(accountId: string): boolean {
  const state = loadDailyReminderState();
  return isReminderEnabledInState(state, accountId);
}

export function setDailyReminderEnabled(accountId: string, enabled: boolean): void {
  const state = loadDailyReminderState();

  if (enabled) {
    delete state.enabledByAccount[accountId];
  } else {
    state.enabledByAccount[accountId] = false;
  }

  saveDailyReminderState(state);
}

export function isValidDailyReminderTime(value: string): value is DailyReminderTime {
  return REMINDER_TIME_PATTERN.test(value);
}

export function getDailyReminderTime(accountId: string): DailyReminderTime {
  const state = loadDailyReminderState();
  return getReminderTimeInState(state, accountId);
}

export function setDailyReminderTime(accountId: string, reminderTime: string): boolean {
  if (!isValidDailyReminderTime(reminderTime)) {
    return false;
  }

  const state = loadDailyReminderState();
  state.reminderTimeByAccount[accountId] = reminderTime;
  saveDailyReminderState(state);
  return true;
}

export function getDailyReminderTimezone(accountId: string): string {
  const state = loadDailyReminderState();
  return state.reminderTimezoneByAccount[accountId] ?? getDefaultTimezone();
}

export function setDailyReminderTimezone(accountId: string, timezone: string): boolean {
  const normalized = timezone.trim();

  if (normalized.length === 0) {
    return false;
  }

  const state = loadDailyReminderState();
  state.reminderTimezoneByAccount[accountId] = normalized;
  saveDailyReminderState(state);
  return true;
}

export function isDailyReminderTimeReached(accountId: string, now: Date = new Date()): boolean {
  const reminderTime = getDailyReminderTime(accountId);
  const [hours, minutes] = reminderTime.split(':').map((value) => Number(value));
  const targetMinutes = hours * 60 + minutes;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  return currentMinutes >= targetMinutes;
}

export async function notifyDailyReminder(input: DailyReminderNotificationInput): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window)) {
    return;
  }

  if (Notification.permission !== 'granted') {
    return;
  }

  const registration = await navigator.serviceWorker.getRegistration();

  if (!registration?.active) {
    return;
  }

  registration.active.postMessage({
    type: 'SHOW_DAILY_REMINDER',
    title: input.title,
    body: input.body,
    accountId: input.accountId,
    accountName: input.accountName,
    date: input.date,
    url: input.url
  });
}
