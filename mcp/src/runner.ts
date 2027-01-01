import { execFile } from 'node:child_process';

export interface CommandResult {
  stdout: string;
  stderr: string;
}

export interface CommandOptions {
  timeoutMs: number;
}

/**
 * Runs an external binary with a fixed argument list. Implementations must never
 * use a shell (to avoid injection) and must honour the timeout.
 */
export type CommandRunner = (
  bin: string,
  args: string[],
  options: CommandOptions
) => Promise<CommandResult>;

export class CommandError extends Error {
  readonly code: string | number | null;
  readonly stderr: string;
  readonly timedOut: boolean;

  constructor(message: string, info: { code?: string | number | null; stderr?: string; timedOut?: boolean }) {
    super(message);
    this.name = 'CommandError';
    this.code = info.code ?? null;
    this.stderr = info.stderr ?? '';
    this.timedOut = info.timedOut ?? false;
  }
}

/**
 * Real runner built on execFile: no shell, hard timeout, bounded output buffer.
 */
export const execFileRunner: CommandRunner = (bin, args, options) =>
  new Promise((resolvePromise, reject) => {
    execFile(
      bin,
      args,
      {
        timeout: options.timeoutMs,
        maxBuffer: 1024 * 1024,
        shell: false,
        windowsHide: true
      },
      (error, stdout, stderr) => {
        if (error) {
          const nodeError = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string };
          const timedOut = nodeError.killed === true && nodeError.signal === 'SIGTERM';
          reject(
            new CommandError(nodeError.message, {
              code: nodeError.code ?? null,
              stderr: typeof stderr === 'string' ? stderr : String(stderr),
              timedOut
            })
          );
          return;
        }

        resolvePromise({
          stdout: typeof stdout === 'string' ? stdout : String(stdout),
          stderr: typeof stderr === 'string' ? stderr : String(stderr)
        });
      }
    );
  });
