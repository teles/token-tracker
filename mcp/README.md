# Token Tracker MCP

Servidor MCP local (stdio) que informa, de dentro de uma CLI de IA, **quanto da cota de assinatura resta**, **quanto dá para gastar hoje** e **se a cota vai sobrar sem uso** — sem login próprio, sem digitação manual e sem telemetria.

É um complemento ao app web Token Tracker: reutiliza as funções puras de `src/domain` (cota, projeção, planejamento, segurança) e não altera o comportamento do app.

## Ferramentas

Todas respondem em português e também retornam `structuredContent` (JSON) para consumo programático.

- **`quanto_resta`** — restante, usado, limite, horário do reset (no seu fuso) e idade dos dados, por provedor e janela.
- **`posso_gastar_hoje`** — orçamento ideal para hoje até o reset. Aceita opcionalmente os dias de trabalho planejados: `dias_uteis: true` (segunda a sexta até o reset) ou `datas: ["AAAA-MM-DD", ...]`.
- **`vai_sobrar`** — projeção de sobra ou esgotamento no ritmo atual, com aviso quando a cota provavelmente vai expirar sem uso. Declara as premissas e avisa quando há dados insuficientes em vez de chutar.

Uma falha em um provedor nunca esconde os demais. Nada é escrito em `stdout` além do protocolo MCP (logs vão para `stderr`).

## Build e execução

Requer Node 22 e pnpm.

```bash
pnpm install
pnpm mcp:build   # gera mcp/dist/server.js e mcp/dist/statusline.js
pnpm mcp:start   # inicia o servidor stdio
```

## Provedores e suas limitações

### 1. GitHub Copilot

Executa `gh api /copilot_internal/user` com `execFile` (sem shell, com timeout). **Nunca lê nem imprime o token.**

- Trata cota ilimitada, entitlement zero, cobrança baseada em tokens, e `gh` ausente ou deslogado, com erros claros.
- O reset é um instante em UTC (`quota_reset_date_utc`); os cálculos usam instantes e a exibição é no seu fuso local.
- **Limitação:** o endpoint `/copilot_internal/user` é **interno e não documentado**, podendo mudar a qualquer momento. O servidor valida a forma da resposta e retorna um erro claro se o formato mudar.
- **Premissa:** para `vai_sobrar`, assume-se um ciclo **mensal** (início da janela = reset − 1 mês) para estimar o ritmo.

Pré-requisitos: ter o [GitHub CLI](https://cli.github.com/) instalado e autenticado (`gh auth login`).

### 2. Claude Code

Usa **apenas** os campos documentados da *status line* do Claude Code (`rate_limits.five_hour`, `seven_day` e `spend_limit`). Veja a [documentação oficial](https://code.claude.com/docs/en/statusline).

**Não** lê keychain, tokens OAuth ou credenciais, e **não** chama endpoints não documentados da Anthropic.

Como funciona: um pequeno script (`mcp/dist/statusline.js`) lê o JSON da status line via `stdin`, salva **somente** os campos de rate limit e um carimbo de tempo em um arquivo local, de forma atômica, e pode repassar o `stdin` para a sua status line atual.

- Reporta a **idade dos dados**; marca janelas **desatualizadas** ou **já resetadas** em vez de apresentá-las como atuais.
- **Limitação:** os limites só existem para assinantes **Pro/Max/Ultra** e só aparecem após a primeira resposta da sessão. Se o Claude Code não estiver rodando, os dados ficam estáticos (e são marcados como antigos). O servidor nunca inventa campos que a documentação não prevê.

## Instalação

### No Claude Code

1. Build: `pnpm mcp:build`.
2. Configure a status line para gravar os limites. Em `~/.claude/settings.json`, encadeie o helper **antes** da sua status line atual (ele repassa o `stdin`):

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "node /CAMINHO/ABSOLUTO/token-tracker-mcp/mcp/dist/statusline.js --passthrough /CAMINHO/ABSOLUTO/sua-statusline.sh"
     }
   }
   ```

   Sem `--passthrough`, o helper apenas grava os dados e não imprime nada.

3. Registre o servidor MCP (`~/.claude.json` ou via `claude mcp add`):

   ```json
   {
     "mcpServers": {
       "token-tracker": {
         "command": "node",
         "args": ["/CAMINHO/ABSOLUTO/token-tracker-mcp/mcp/dist/server.js"]
       }
     }
   }
   ```

### No Copilot CLI

Jeito mais simples, com `copilot mcp add` (grava em `~/.copilot/mcp-config.json`):

```bash
copilot mcp add token-tracker -- node /CAMINHO/ABSOLUTO/token-tracker-mcp/mcp/dist/server.js
```

Ou manualmente em `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "token-tracker": {
      "type": "local",
      "command": "node",
      "args": ["/CAMINHO/ABSOLUTO/token-tracker-mcp/mcp/dist/server.js"],
      "tools": ["*"]
    }
  }
}
```

Depois é só pedir, por exemplo, "quanto me resta de cota?" ou chamar `quanto_resta`, `posso_gastar_hoje` e `vai_sobrar`.

## Variáveis de ambiente

- `TOKEN_TRACKER_CLAUDE_DATA_FILE` — caminho do arquivo de dados do Claude (padrão: `~/.token-tracker-mcp/claude-statusline.json`).
- `TOKEN_TRACKER_GH_BIN` — binário do `gh` a usar (padrão: `gh`).
- `TOKEN_TRACKER_TZ` — fuso horário para exibição (padrão: fuso do sistema).

## Testes

```bash
pnpm test   # roda web + MCP (vitest, com relógio e runner injetados; sem rede/gh real)
```
