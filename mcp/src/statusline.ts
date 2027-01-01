import { spawn } from 'node:child_process';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { resolveClaudeDataFile } from './providers/paths';

/**
 * Claude Code status line helper.
 *
 * Reads the status line JSON from stdin, persists ONLY the documented rate-limit
 * fields (plus a capture timestamp) to a local file atomically, and can forward
 * stdin to an existing status line command so the user's status line keeps working.
 *
 * It never reads the keychain, OAuth tokens or credentials, and never calls any
 * Anthropic endpoint. See https://code.claude.com/docs/en/statusline
 */

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function pickNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function pickString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

interface WindowOut {
  used_percentage?: number;
  resets_at?: number;
  used_usd?: number;
  limit_usd?: number;
  period?: string;
}

function extractWindow(raw: unknown, includeSpend: boolean): WindowOut | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const source = raw as Record<string, unknown>;
  const out: WindowOut = {};
  const usedPercentage = pickNumber(source.used_percentage);
  const resetsAt = pickNumber(source.resets_at);
  if (usedPercentage !== undefined) {
    out.used_percentage = usedPercentage;
  }
  if (resetsAt !== undefined) {
    out.resets_at = resetsAt;
  }
  if (includeSpend) {
    const usedUsd = pickNumber(source.used_usd);
    const limitUsd = pickNumber(source.limit_usd);
    const period = pickString(source.period);
    if (usedUsd !== undefined) {
      out.used_usd = usedUsd;
    }
    if (limitUsd !== undefined) {
      out.limit_usd = limitUsd;
    }
    if (period !== undefined) {
      out.period = period;
    }
  }
  return out.used_percentage !== undefined && out.resets_at !== undefined ? out : undefined;
}

function extractRateLimits(input: string): Record<string, WindowOut> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const rateLimits = (parsed as Record<string, unknown>).rate_limits;
  if (typeof rateLimits !== 'object' || rateLimits === null) {
    return null;
  }
  const source = rateLimits as Record<string, unknown>;
  const result: Record<string, WindowOut> = {};
  const fiveHour = extractWindow(source.five_hour, false);
  const sevenDay = extractWindow(source.seven_day, false);
  const spendLimit = extractWindow(source.spend_limit, true);
  if (fiveHour) {
    result.five_hour = fiveHour;
  }
  if (sevenDay) {
    result.seven_day = sevenDay;
  }
  if (spendLimit) {
    result.spend_limit = spendLimit;
  }
  return Object.keys(result).length > 0 ? result : null;
}

async function persistAtomically(filePath: string, payload: unknown): Promise<void> {
  const dir = dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, filePath);
}

function parsePassthrough(argv: string[]): string[] | null {
  const index = argv.indexOf('--passthrough');
  if (index < 0) {
    return null;
  }
  const command = argv.slice(index + 1).filter((item) => item.length > 0);
  return command.length > 0 ? command : null;
}

function runPassthrough(command: string[], input: string): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), {
      stdio: ['pipe', 'inherit', 'inherit'],
      shell: false
    });
    child.on('error', () => resolve());
    child.on('close', () => resolve());
    child.stdin.on('error', () => {
      /* ignore broken pipe */
    });
    child.stdin.write(input);
    child.stdin.end();
  });
}

async function main(): Promise<void> {
  const input = await readStdin();

  try {
    const rateLimits = extractRateLimits(input);
    if (rateLimits) {
      const filePath = resolveClaudeDataFile(process.env);
      await persistAtomically(filePath, {
        source: 'claude-code-statusline',
        capturedAt: new Date().toISOString(),
        rate_limits: rateLimits
      });
    }
  } catch (error) {
    process.stderr.write(`token-tracker statusline: falha ao salvar dados: ${String(error)}\n`);
  }

  const passthrough = parsePassthrough(process.argv.slice(2));
  if (passthrough) {
    await runPassthrough(passthrough, input);
  }
}

main().catch((error) => {
  process.stderr.write(`token-tracker statusline: ${String(error)}\n`);
  process.exit(0);
});
