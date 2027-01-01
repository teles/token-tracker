import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PlannedDaysInput } from './analysis';
import {
  buildPossoGastarHoje,
  buildQuantoResta,
  buildVaiSobrar,
  gatherResults,
  type ServerDeps
} from './tools';

const janelaSchema = z.array(z.unknown());

const provedorOutput = z.object({
  providerId: z.string(),
  providerLabel: z.string(),
  ok: z.boolean(),
  error: z.string().optional(),
  janelas: janelaSchema
});

const baseOutputShape = {
  ferramenta: z.string(),
  geradoEm: z.string(),
  provedores: z.array(provedorOutput)
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** True only for dates that exist in the calendar (rejects 2027-13-45, 2027-02-30...). */
export function isRealIsoDate(value: string): boolean {
  if (!datePattern.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const plannedDateSchema = z
  .string()
  .regex(datePattern, 'Use o formato AAAA-MM-DD')
  .superRefine((value, ctx) => {
    if (datePattern.test(value) && !isRealIsoDate(value)) {
      ctx.addIssue({
        code: 'custom',
        message: `Data inexistente no calendário: ${value}. Use uma data real no formato AAAA-MM-DD.`
      });
    }
  });

export const plannedShape = {
  dias_uteis: z
    .boolean()
    .optional()
    .describe('Quando verdadeiro, conta segunda a sexta até o reset como dias de trabalho.'),
  datas: z
    .array(plannedDateSchema)
    .optional()
    .describe('Datas específicas (AAAA-MM-DD) em que você planeja trabalhar até o reset.')
};

export function registerTools(server: McpServer, deps: ServerDeps): void {
  server.registerTool(
    'quanto_resta',
    {
      title: 'Quanto resta',
      description:
        'Mostra quanto de cota resta (restante, usado, limite, horário do reset e idade dos dados) por provedor e janela.',
      inputSchema: {},
      outputSchema: baseOutputShape
    },
    async () => {
      const results = await gatherResults(deps);
      const { text, structured } = buildQuantoResta(deps, results);
      return { content: [{ type: 'text', text }], structuredContent: structured };
    }
  );

  server.registerTool(
    'posso_gastar_hoje',
    {
      title: 'Posso gastar hoje',
      description:
        'Calcula o orçamento ideal para hoje até o reset. Opcionalmente considera os dias de trabalho planejados (dias úteis ou datas específicas).',
      inputSchema: plannedShape,
      outputSchema: { ...baseOutputShape, planejamento: z.unknown().optional() }
    },
    async (args) => {
      const planned: PlannedDaysInput | undefined =
        args.dias_uteis || (args.datas && args.datas.length > 0)
          ? { weekdaysOnly: args.dias_uteis, dates: args.datas }
          : undefined;
      const results = await gatherResults(deps);
      const { text, structured } = buildPossoGastarHoje(deps, results, planned);
      return { content: [{ type: 'text', text }], structuredContent: structured };
    }
  );

  server.registerTool(
    'vai_sobrar',
    {
      title: 'Vai sobrar',
      description:
        'Projeta a sobra ou o esgotamento da cota no ritmo atual, avisando quando a cota provavelmente vai expirar sem uso. Declara as premissas e indica quando há poucos dados.',
      inputSchema: {},
      outputSchema: baseOutputShape
    },
    async () => {
      const results = await gatherResults(deps);
      const { text, structured } = buildVaiSobrar(deps, results);
      return { content: [{ type: 'text', text }], structuredContent: structured };
    }
  );
}
