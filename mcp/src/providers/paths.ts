import { homedir } from 'node:os';
import { join } from 'node:path';

export const CLAUDE_DATA_ENV = 'TOKEN_TRACKER_CLAUDE_DATA_FILE';

/**
 * Local file where the Claude Code status line helper persists the documented
 * rate-limit fields. Defaults to a dedicated directory under the user's home
 * (never ~/.claude or other tools' config). Overridable for tests/config.
 */
export function resolveClaudeDataFile(env: NodeJS.ProcessEnv = process.env): string {
  return env[CLAUDE_DATA_ENV] || join(homedir(), '.token-tracker-mcp', 'claude-statusline.json');
}
