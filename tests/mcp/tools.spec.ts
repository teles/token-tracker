import { describe, expect, it } from 'vitest';
import { buildPossoGastarHoje, buildQuantoResta, buildVaiSobrar, gatherResults } from '../../mcp/src/tools';
import { COPILOT_SAMPLE, fixedClock, makeDeps, runnerReturning } from './helpers';

const deps = makeDeps({
  clock: fixedClock('2026-12-20T00:00:00Z', 'America/Sao_Paulo'),
  run: runnerReturning(JSON.stringify(COPILOT_SAMPLE)),
  env: { TOKEN_TRACKER_CLAUDE_DATA_FILE: '/tmp/does-not-exist.json' },
  readFile: async () => null // Claude data absent -> that provider fails.
});

describe('tools gathering', () => {
  it('keeps a working provider when another fails', async () => {
    const results = await gatherResults(deps);
    const copilot = results.find((r) => r.providerId === 'copilot')!;
    const claude = results.find((r) => r.providerId === 'claude')!;
    expect(copilot.ok).toBe(true);
    expect(claude.ok).toBe(false);
  });

  it('quanto_resta reports both providers with structured content', async () => {
    const results = await gatherResults(deps);
    const { text, structured } = buildQuantoResta(deps, results);
    expect(text).toContain('GitHub Copilot');
    expect(text).toContain('Claude Code');
    expect(text).toContain('(indisponível)');
    expect(structured.provedores).toHaveLength(2);
    expect(structured.ferramenta).toBe('quanto_resta');
  });

  it('posso_gastar_hoje accepts planned weekdays', async () => {
    const results = await gatherResults(deps);
    const { text, structured } = buildPossoGastarHoje(deps, results, { weekdaysOnly: true });
    expect(text).toContain('/dia');
    expect(structured.ferramenta).toBe('posso_gastar_hoje');
  });

  it('vai_sobrar produces a projection section', async () => {
    const results = await gatherResults(deps);
    const { text, structured } = buildVaiSobrar(deps, results);
    expect(text).toContain('Projeção');
    expect(structured.ferramenta).toBe('vai_sobrar');
  });
});
