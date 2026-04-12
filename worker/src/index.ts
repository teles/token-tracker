import { importJWK, SignJWT } from 'jose';

interface Env {
  DB: D1Database;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT?: string;
  ALLOWED_ORIGIN?: string;
}

interface SyncAccountPayload {
  accountId: string;
  accountName: string;
  reminderEnabled: boolean;
  reminderTime: string;
  timezone: string;
  plannedOnDates: string[];
}

interface SyncPayload {
  clientId: string;
  syncedAt: string;
  subscription: PushSubscriptionJSON;
  accounts: SyncAccountPayload[];
}

interface PushSubscriptionJSON {
  endpoint?: string;
  expirationTime?: number | null;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

interface ReminderRow {
  client_id: string;
  account_id: string;
  reminder_time: string;
  timezone: string;
  planned_on_dates: string;
  last_sent_date: string | null;
  endpoint: string;
  account_name: string;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REMINDER_TIME_PATTERN = /^(?:[01]\d|2[0-3]):(?:00|30)$/;

function toJsonResponse(
  body: Record<string, unknown>,
  status: number,
  request: Request,
  env: Env
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(request, env)
    }
  });
}

function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const configuredOrigin = env.ALLOWED_ORIGIN?.trim();
  const requestOrigin = request.headers.get('Origin');
  const allowOrigin = !configuredOrigin || configuredOrigin === '*'
    ? '*'
    : configuredOrigin;

  if (configuredOrigin && configuredOrigin !== '*' && requestOrigin && requestOrigin !== configuredOrigin) {
    return {
      'Access-Control-Allow-Origin': configuredOrigin,
      Vary: 'Origin'
    };
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin'
  };
}

function isAllowedOrigin(request: Request, env: Env): boolean {
  const configuredOrigin = env.ALLOWED_ORIGIN?.trim();
  const requestOrigin = request.headers.get('Origin');

  if (!configuredOrigin || configuredOrigin === '*' || !requestOrigin) {
    return true;
  }

  return requestOrigin === configuredOrigin;
}

function parseSyncPayload(input: unknown): SyncPayload | null {
  if (!input || typeof input !== 'object') {
    return null;
  }

  const payload = input as Partial<SyncPayload>;
  const clientId = typeof payload.clientId === 'string' ? payload.clientId.trim() : '';
  const syncedAt = typeof payload.syncedAt === 'string' ? payload.syncedAt : '';
  const subscription = payload.subscription;
  const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];

  if (clientId.length === 0 || syncedAt.length === 0) {
    return null;
  }

  if (!subscription || typeof subscription !== 'object') {
    return null;
  }

  if (
    typeof subscription.endpoint !== 'string' ||
    !subscription.keys ||
    typeof subscription.keys.p256dh !== 'string' ||
    typeof subscription.keys.auth !== 'string'
  ) {
    return null;
  }

  const parsedAccounts: SyncAccountPayload[] = [];

  for (const candidate of accounts) {
    if (!candidate || typeof candidate !== 'object') {
      continue;
    }

    const account = candidate as Partial<SyncAccountPayload>;

    if (
      typeof account.accountId !== 'string' ||
      typeof account.accountName !== 'string' ||
      typeof account.reminderEnabled !== 'boolean' ||
      typeof account.reminderTime !== 'string' ||
      typeof account.timezone !== 'string' ||
      !Array.isArray(account.plannedOnDates)
    ) {
      continue;
    }

    if (!REMINDER_TIME_PATTERN.test(account.reminderTime)) {
      continue;
    }

    const plannedOnDates = account.plannedOnDates
      .filter((date): date is string => typeof date === 'string' && ISO_DATE_PATTERN.test(date))
      .sort((a, b) => a.localeCompare(b));

    parsedAccounts.push({
      accountId: account.accountId,
      accountName: account.accountName,
      reminderEnabled: account.reminderEnabled,
      reminderTime: account.reminderTime,
      timezone: account.timezone,
      plannedOnDates
    });
  }

  return {
    clientId,
    syncedAt,
    subscription: {
      endpoint: subscription.endpoint,
      expirationTime: subscription.expirationTime,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth
      }
    },
    accounts: parsedAccounts
  };
}

async function handleSync(request: Request, env: Env): Promise<Response> {
  if (!isAllowedOrigin(request, env)) {
    return toJsonResponse({ ok: false, error: 'origin-not-allowed' }, 403, request, env);
  }

  let rawPayload: unknown;

  try {
    rawPayload = await request.json();
  } catch {
    return toJsonResponse({ ok: false, error: 'invalid-json' }, 400, request, env);
  }

  const payload = parseSyncPayload(rawPayload);

  if (!payload) {
    return toJsonResponse({ ok: false, error: 'invalid-payload' }, 400, request, env);
  }

  const nowIso = new Date().toISOString();
  const subscription = payload.subscription;
  const accountIds = payload.accounts.map((account) => account.accountId);
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO clients (client_id, endpoint, p256dh, auth, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_id) DO UPDATE SET
         endpoint = excluded.endpoint,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         updated_at = excluded.updated_at`
    ).bind(
      payload.clientId,
      subscription.endpoint ?? '',
      subscription.keys?.p256dh ?? '',
      subscription.keys?.auth ?? '',
      nowIso,
      nowIso
    )
  ];

  for (const account of payload.accounts) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO account_reminders (
          client_id,
          account_id,
          account_name,
          enabled,
          reminder_time,
          timezone,
          planned_on_dates,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(client_id, account_id) DO UPDATE SET
          account_name = excluded.account_name,
          enabled = excluded.enabled,
          reminder_time = excluded.reminder_time,
          timezone = excluded.timezone,
          planned_on_dates = excluded.planned_on_dates,
          updated_at = excluded.updated_at`
      ).bind(
        payload.clientId,
        account.accountId,
        account.accountName,
        account.reminderEnabled ? 1 : 0,
        account.reminderTime,
        account.timezone,
        JSON.stringify(account.plannedOnDates),
        nowIso,
        nowIso
      )
    );
  }

  if (accountIds.length === 0) {
    statements.push(
      env.DB.prepare('DELETE FROM account_reminders WHERE client_id = ?').bind(payload.clientId)
    );
  } else {
    const placeholders = accountIds.map(() => '?').join(', ');
    statements.push(
      env.DB.prepare(
        `DELETE FROM account_reminders
         WHERE client_id = ?
         AND account_id NOT IN (${placeholders})`
      ).bind(payload.clientId, ...accountIds)
    );
  }

  await env.DB.batch(statements);

  return toJsonResponse(
    {
      ok: true,
      syncedAccounts: payload.accounts.length,
      syncedAt: nowIso
    },
    200,
    request,
    env
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let raw = '';

  for (const value of bytes) {
    raw += String.fromCharCode(value);
  }

  return btoa(raw)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const raw = atob(padded);
  const output = new Uint8Array(raw.length);

  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }

  return output;
}

function buildVapidPrivateJwk(vapidPublicKey: string, vapidPrivateKey: string): JsonWebKey {
  const publicKeyBytes = fromBase64Url(vapidPublicKey);

  if (publicKeyBytes.length !== 65 || publicKeyBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID public key format');
  }

  const privateKeyBytes = fromBase64Url(vapidPrivateKey);

  if (privateKeyBytes.length !== 32) {
    throw new Error('Invalid VAPID private key format');
  }

  return {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64Url(publicKeyBytes.slice(1, 33)),
    y: toBase64Url(publicKeyBytes.slice(33, 65)),
    d: toBase64Url(privateKeyBytes)
  };
}

async function buildVapidJwt(env: Env, audience: string): Promise<string> {
  const vapidJwk = buildVapidPrivateJwk(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const privateKey = await importJWK(vapidJwk, 'ES256');
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiration = issuedAt + 60 * 60 * 12;

  return new SignJWT({
    sub: env.VAPID_SUBJECT?.trim() || 'mailto:admin@example.com'
  })
    .setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
    .setAudience(audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiration)
    .sign(privateKey);
}

function toLocalDateAndMinutes(now: Date, timezone: string): { isoDate: string; minutesOfDay: number } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = formatter.formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const isoDate = `${values.year}-${values.month}-${values.day}`;
  const minutesOfDay = Number(values.hour) * 60 + Number(values.minute);

  if (!ISO_DATE_PATTERN.test(isoDate) || !Number.isFinite(minutesOfDay)) {
    throw new Error('Invalid local date conversion');
  }

  return {
    isoDate,
    minutesOfDay
  };
}

function parseReminderTimeMinutes(reminderTime: string): number {
  const [hours, minutes] = reminderTime.split(':').map((value) => Number(value));
  return hours * 60 + minutes;
}

function shouldSendForTimeWindow(currentMinutes: number, targetMinutes: number): boolean {
  return currentMinutes >= targetMinutes && currentMinutes < targetMinutes + 30;
}

async function sendPushNotification(
  env: Env,
  endpoint: string,
  _accountId: string,
  _accountName: string,
  _date: string
): Promise<Response> {
  const audienceUrl = new URL(endpoint);
  const audience = `${audienceUrl.protocol}//${audienceUrl.host}`;
  const vapidJwt = await buildVapidJwt(env, audience);

  return fetch(endpoint, {
    method: 'POST',
    headers: {
      TTL: '300',
      Urgency: 'normal',
      Authorization: `vapid t=${vapidJwt}, k=${env.VAPID_PUBLIC_KEY}`,
      'Crypto-Key': `p256ecdsa=${env.VAPID_PUBLIC_KEY}`
    }
  });
}

async function processDueReminders(env: Env): Promise<void> {
  const result = await env.DB.prepare(
    `SELECT
      ar.client_id,
      ar.account_id,
      ar.account_name,
      ar.reminder_time,
      ar.timezone,
      ar.planned_on_dates,
      ar.last_sent_date,
      c.endpoint
    FROM account_reminders ar
    INNER JOIN clients c ON c.client_id = ar.client_id
    WHERE ar.enabled = 1`
  ).all<ReminderRow>();
  const rows = result.results ?? [];
  const now = new Date();

  for (const row of rows) {
    if (!REMINDER_TIME_PATTERN.test(row.reminder_time)) {
      continue;
    }

    let localClock: { isoDate: string; minutesOfDay: number };

    try {
      localClock = toLocalDateAndMinutes(now, row.timezone || 'UTC');
    } catch {
      localClock = toLocalDateAndMinutes(now, 'UTC');
    }

    let plannedOnDates: string[] = [];

    try {
      const parsed = JSON.parse(row.planned_on_dates);
      plannedOnDates = Array.isArray(parsed)
        ? parsed.filter((value): value is string => typeof value === 'string' && ISO_DATE_PATTERN.test(value))
        : [];
    } catch {
      plannedOnDates = [];
    }

    if (!plannedOnDates.includes(localClock.isoDate)) {
      continue;
    }

    if (row.last_sent_date === localClock.isoDate) {
      continue;
    }

    const targetMinutes = parseReminderTimeMinutes(row.reminder_time);

    if (!shouldSendForTimeWindow(localClock.minutesOfDay, targetMinutes)) {
      continue;
    }

    const response = await sendPushNotification(
      env,
      row.endpoint,
      row.account_id,
      row.account_name,
      localClock.isoDate
    );

    if (response.status >= 200 && response.status < 300) {
      await env.DB.prepare(
        `UPDATE account_reminders
         SET last_sent_date = ?, updated_at = ?
         WHERE client_id = ? AND account_id = ?`
      ).bind(
        localClock.isoDate,
        new Date().toISOString(),
        row.client_id,
        row.account_id
      ).run();

      continue;
    }

    if (response.status === 404 || response.status === 410) {
      await env.DB.prepare('DELETE FROM clients WHERE client_id = ?')
        .bind(row.client_id)
        .run();
    }
  }
}

async function handleFetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(request, env)
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/push/health') {
    return toJsonResponse({ ok: true }, 200, request, env);
  }

  if (request.method === 'POST' && url.pathname === '/api/push/sync') {
    return handleSync(request, env);
  }

  return toJsonResponse({ ok: false, error: 'not-found' }, 404, request, env);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleFetch(request, env);
  },
  async scheduled(_: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(processDueReminders(env));
  }
};
