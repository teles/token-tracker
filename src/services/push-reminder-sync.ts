import {
  getDailyReminderTime,
  getDailyReminderTimezone,
  isDailyReminderEnabled
} from '@/services/daily-reminder';
import { listActiveReminderPlanningSnapshots } from '@/services/tracker-workspace';

const PUSH_REMINDER_CLIENT_ID_STORAGE_KEY = 'token-tracker:push-reminder-client-id:v1';

type PushReminderSyncErrorCode =
  | 'not-configured'
  | 'unsupported'
  | 'permission-required'
  | 'permission-denied'
  | 'subscription-failed'
  | 'request-failed';

interface PushReminderSyncAccountPayload {
  accountId: string;
  accountName: string;
  reminderEnabled: boolean;
  reminderTime: string;
  timezone: string;
  plannedOnDates: string[];
}

interface PushReminderSyncPayload {
  clientId: string;
  syncedAt: string;
  subscription: PushSubscriptionJSON;
  accounts: PushReminderSyncAccountPayload[];
}

interface PushReminderSyncOptions {
  requestPermission?: boolean;
}

export interface PushReminderSyncResult {
  ok: boolean;
  errorCode?: PushReminderSyncErrorCode;
  status?: number;
  syncedAccounts?: number;
}

function getStorage(): Storage | null {
  if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
    return null;
  }

  return globalThis.localStorage;
}

function buildFallbackClientId(): string {
  const randomChunk = Math.floor(Math.random() * 1_000_000_000).toString(16).padStart(8, '0');
  return `client-${Date.now().toString(16)}-${randomChunk}`;
}

function getOrCreatePushReminderClientId(): string {
  const storage = getStorage();

  if (!storage) {
    return buildFallbackClientId();
  }

  const existing = storage.getItem(PUSH_REMINDER_CLIENT_ID_STORAGE_KEY);

  if (existing) {
    return existing;
  }

  const nextId =
    typeof globalThis !== 'undefined' &&
    'crypto' in globalThis &&
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : buildFallbackClientId();

  storage.setItem(PUSH_REMINDER_CLIENT_ID_STORAGE_KEY, nextId);
  return nextId;
}

function getPushSyncEndpoint(): string | null {
  const endpoint = import.meta.env.VITE_PUSH_REMINDER_SYNC_ENDPOINT;

  if (typeof endpoint !== 'string' || endpoint.trim().length === 0) {
    return null;
  }

  return endpoint.trim();
}

function getPushVapidPublicKey(): string | null {
  const key = import.meta.env.VITE_PUSH_VAPID_PUBLIC_KEY;

  if (typeof key !== 'string' || key.trim().length === 0) {
    return null;
  }

  return key.trim();
}

function base64UrlToUint8Array(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const decoded = atob(padded);
  const output = new Uint8Array(decoded.length);

  for (let index = 0; index < decoded.length; index += 1) {
    output[index] = decoded.charCodeAt(index);
  }

  return output;
}

async function getOrCreatePushSubscription(
  registration: ServiceWorkerRegistration,
  vapidPublicKey: string
): Promise<PushSubscription | null> {
  const existing = await registration.pushManager.getSubscription();

  if (existing) {
    return existing;
  }

  try {
    return await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(vapidPublicKey) as unknown as BufferSource
    });
  } catch {
    return null;
  }
}

function buildPushReminderSyncPayload(subscription: PushSubscriptionJSON): PushReminderSyncPayload {
  const planningSnapshots = listActiveReminderPlanningSnapshots();
  const accounts: PushReminderSyncAccountPayload[] = planningSnapshots.map((snapshot) => ({
    accountId: snapshot.accountId,
    accountName: snapshot.accountName,
    reminderEnabled: isDailyReminderEnabled(snapshot.accountId),
    reminderTime: getDailyReminderTime(snapshot.accountId),
    timezone: getDailyReminderTimezone(snapshot.accountId),
    plannedOnDates: [...snapshot.plannedOnDates]
  }));

  return {
    clientId: getOrCreatePushReminderClientId(),
    syncedAt: new Date().toISOString(),
    subscription,
    accounts
  };
}

function isPushRuntimeSupported(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

async function resolveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  const existing = await navigator.serviceWorker.getRegistration();

  if (existing) {
    return existing;
  }

  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export function isPushReminderSyncConfigured(): boolean {
  return !!getPushSyncEndpoint() && !!getPushVapidPublicKey();
}

export async function syncPushReminderSettings(
  options: PushReminderSyncOptions = {}
): Promise<PushReminderSyncResult> {
  const endpoint = getPushSyncEndpoint();
  const vapidPublicKey = getPushVapidPublicKey();

  if (!endpoint || !vapidPublicKey) {
    return {
      ok: false,
      errorCode: 'not-configured'
    };
  }

  if (!isPushRuntimeSupported()) {
    return {
      ok: false,
      errorCode: 'unsupported'
    };
  }

  if (Notification.permission === 'denied') {
    return {
      ok: false,
      errorCode: 'permission-denied'
    };
  }

  if (options.requestPermission && Notification.permission !== 'granted') {
    const requested = await Notification.requestPermission();

    if (requested === 'denied') {
      return {
        ok: false,
        errorCode: 'permission-denied'
      };
    }
  }

  if (Notification.permission !== 'granted') {
    return {
      ok: false,
      errorCode: 'permission-required'
    };
  }

  const registration = await resolveServiceWorkerRegistration();

  if (!registration) {
    return {
      ok: false,
      errorCode: 'unsupported'
    };
  }

  const subscription = await getOrCreatePushSubscription(registration, vapidPublicKey);

  if (!subscription) {
    return {
      ok: false,
      errorCode: 'subscription-failed'
    };
  }

  const subscriptionPayload = subscription.toJSON();

  if (
    typeof subscriptionPayload.endpoint !== 'string' ||
    !subscriptionPayload.keys ||
    typeof subscriptionPayload.keys.p256dh !== 'string' ||
    typeof subscriptionPayload.keys.auth !== 'string'
  ) {
    return {
      ok: false,
      errorCode: 'subscription-failed'
    };
  }

  const payload = buildPushReminderSyncPayload(subscriptionPayload);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      return {
        ok: false,
        errorCode: 'request-failed',
        status: response.status
      };
    }

    return {
      ok: true,
      syncedAccounts: payload.accounts.length
    };
  } catch {
    return {
      ok: false,
      errorCode: 'request-failed'
    };
  }
}
