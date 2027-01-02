import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { AgentId, ClaudeModel } from '@/lib/agent'
import { type AgentLogEntry, type ClaudeEvent, claudeLogReader, codexLogEntry, grokLogReader } from '@/lib/agent-log'

interface AgentRun {
  /** Pasta da sessão, com o caminho inteiro. */
  folder: string
  /** Comando que abre a ponte, a única ferramenta que a IA recebe. */
  bridge: { command: string; args: string[] }
  /** Formato do relatório final. */
  schema: object
  /** Conversa a continuar. */
  thread: string | null
  /** Só o Claude usa. */
  model: ClaudeModel
}

interface AgentOutput {
  thread?: string
  entries: AgentLogEntry[]
  /** Por que a IA parou. */
  failure?: string
  /** O serviço da IA caiu; não é um problema da conta. */
  outage?: boolean
  /** Relatório final, para a IA que não grava `result.json` sozinha. */
  report?: object
}

interface AgentDriver {
  /** Termina com erro se a pessoa não entrou na conta. */
  status: string[]
  /** Para a IA que termina sem erro mesmo desconectada: confere o que `status` escreveu. */
  connected?: (output: string) => boolean
  env: Record<string, string>
  args: (run: AgentRun) => string[]
  /** Para a IA que não lê o prompt pela entrada padrão: grava antes os arquivos de que ela precisa. */
  prepare?: (run: AgentRun, prompt: string) => void
  /** Uma leitura por execução: o Claude separa a chamada da ferramenta e a resposta dela. */
  reader: () => (line: string, at: number) => AgentOutput
}

/**
 * Pasta do Grok só do painel, com login próprio. Ele não tem opção para ignorar a configuração pessoal de `~/.grok`,
 * e copiar o login de lá derrubaria um dos dois quando o token fosse renovado.
 */
const GROK_HOME = path.join(homedir(), '.social-farm', 'grok')
/** Sem isto, o Grok passa a sessão inteira em um ou dois vídeos, conferindo a imagem a cada espera. */
const GROK_PACE = `Ritmo da navegação, depois de iniciar o relógio:
- Vá passando os vídeos, como uma pessoa no feed. Para cada um: ler uma vez, assistir e proximo.
- Na maioria, chame assistir uma única vez, de 8 a 20 segundos, e passe com proximo. Fora do tema ou anúncio: proximo logo após ler.
- Em cerca de um a cada quatro vídeos do tema, fique mais, até 45 segundos somados. Nunca passe disso no mesmo vídeo, mesmo sem ter chegado ao fim: conte em videosPartial e chame proximo.
- Não use ver depois de cada assistir. Uma captura a cada três ou quatro vídeos basta para validar a reprodução, ou quando ler não esclarecer a tela.
- Depois de uma busca, abra um resultado e continue com proximo a partir dele.
- Aja logo, sem longas análises entre uma ação e outra: o relógio corre enquanto você pensa.

Curtidas e comentários. Estas regras substituem a exigência de ver até o fim para curtir:
- Curta de 2 a 4 vídeos do tema por sessão, um por autor, com curtir logo após assistir pelo menos 15 segundos somados e antes de proximo. Nunca anúncio, publicidade nem tema sensível. Se curtir falhar, siga sem repetir.
- Curtir não muda a contagem: vídeo que não chegou ao fim continua em videosPartial.
- Sugira até dois comentários por sessão, em vídeos do tema e de autores diferentes, se restarem mais de 90 segundos. Abra os comentários, leia, feche, use assistir de novo no mesmo vídeo e chame comentar, com autor e trecho exato da legenda.
- O texto é curto e específico do vídeo, sem inventar experiência nem citar aplicativo ou marca. Quem aprova é a pessoa no painel. Sem aprovação, siga com proximo.`
const grokPrompt = (folder: string): string => path.join(folder, 'prompt.txt')

/** A pasta da sessão já é a atual e tem `schema.json`. O prompt vai pela entrada padrão, salvo para quem tem `prepare`. */
export const agentDrivers: Record<AgentId, AgentDriver> = {
  codex: {
    status: ['login', 'status'],
    env: {},
    args: ({ bridge, thread }) => [
      'exec',
      ...(thread ? ['resume'] : []),
      '--ignore-user-config',
      '--disable', 'shell_tool',
      '--disable', 'unified_exec',
      '--disable', 'multi_agent',
      '--skip-git-repo-check',
      '--json',
      '-c',
      `mcp_servers.ugc={command=${JSON.stringify(bridge.command)},args=${JSON.stringify(bridge.args)}` +
        ',required=true,default_tools_approval_mode="approve",tool_timeout_sec=120}',
      '-c', 'sandbox_mode="read-only"',
      '--output-schema', 'schema.json',
      '-o', 'result.json',
      ...(thread ? [thread] : []),
      '-',
    ],
    reader: () => (line, at) => {
      const event = JSON.parse(line)
      const entry = codexLogEntry(event, at)
      return {
        thread: event.type === 'thread.started' ? event.thread_id : undefined,
        entries: entry ? [entry] : [],
        failure: event.type === 'error' || event.type === 'turn.failed' ? entry?.text : undefined,
      }
    },
  },
  claude: {
    status: ['auth', 'status'],
    env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ENABLE_TOOL_SEARCH: 'false', MCP_TOOL_TIMEOUT: '120000' },
    args: ({ bridge, schema, thread, model }) => [
      '-p',
      '--output-format', 'stream-json',
      '--verbose',
      // Sem terminal, sem arquivos e sem a configuração pessoal: só a ponte.
      '--tools', '',
      '--setting-sources', '',
      '--strict-mcp-config',
      '--mcp-config', JSON.stringify({ mcpServers: { ugc: { type: 'stdio', ...bridge } } }),
      '--allowedTools', 'mcp__ugc',
      '--permission-mode', 'dontAsk',
      '--disable-slash-commands',
      '--json-schema', JSON.stringify(schema),
      ...(model === 'default' ? [] : ['--model', model]),
      ...(thread ? ['--resume', thread] : []),
    ],
    reader: () => {
      const log = claudeLogReader()
      return (line, at) => {
        const event: ClaudeEvent = JSON.parse(line)
        const entries = log(event, at)
        const failed = event.type === 'result' && event.is_error === true
        return {
          thread: event.type === 'system' && event.subtype === 'init' ? event.session_id : undefined,
          entries,
          failure: failed ? entries[0]?.text : undefined,
          outage: failed && (event.api_error_status ?? 0) >= 500,
          report: event.type === 'result' ? event.structured_output : undefined,
        }
      }
    },
  },
  grok: {
    status: ['models'],
    connected: (output) => !/not authenticated/i.test(output),
    env: {
      GROK_HOME,
      GROK_DISABLE_AUTOUPDATER: '1',
      GROK_MEMORY: '0',
      // Sem os conectores da conta do Grok: a ponte é a única MCP.
      GROK_MANAGED_MCPS_ENABLED: 'false',
      GROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED: 'false',
      // O padrão corta a leitura da tela em 20 mil bytes.
      GROK_MAX_MCP_OUTPUT_BYTES: '4000000',
      // Por padrão, ele também carrega o que é do Claude Code e do Cursor.
      ...Object.fromEntries(['CLAUDE', 'CURSOR'].flatMap((vendor) =>
        ['SKILLS', 'RULES', 'AGENTS', 'MCPS', 'HOOKS'].map((kind) => [`GROK_${vendor}_${kind}_ENABLED`, 'false']))),
    },
    prepare: ({ folder, bridge }, prompt) => {
      writeFileSync(grokPrompt(folder), prompt)
      mkdirSync(GROK_HOME, { recursive: true })
      // Um texto JSON também é um texto TOML válido. A ponte fica aqui porque o Grok ignora a configuração de pastas não confiáveis.
      writeFileSync(path.join(GROK_HOME, 'config.toml'), [
        '[skills]',
        `ignore = ${JSON.stringify(['.agents', '.claude', '.cursor'].map((name) => path.join(homedir(), name)))}`,
        '[mcp_servers.ugc]',
        `command = ${JSON.stringify(bridge.command)}`,
        `args = ${JSON.stringify(bridge.args)}`,
        'tool_timeout_sec = 120',
        '',
      ].join('\n'))
    },
    args: ({ folder, schema, thread }) => [
      '--prompt-file', grokPrompt(folder),
      '--output-format', 'streaming-messages-json',
      // Só as duas ferramentas que chamam a ponte. Uma lista vazia liberaria todas, com terminal e arquivos.
      '--tools', 'search_tool,use_tool',
      '--no-subagents',
      '--no-plan',
      '--disable-web-search',
      '--permission-mode', 'dontAsk',
      // Só há a ponte. Com `MCPTool(ugc__*)`, chamar `ler` no lugar de `ugc__ler` cancelaria a sessão em vez de devolver um erro.
      '--allow', 'MCPTool',
      // `use_tool` aceita argumentos vindos de um arquivo; sem leitura, não abre nenhum. `Read` sem o padrão bloquearia `search_tool`.
      ...['Read(**)', 'Edit', 'Bash'].flatMap((rule) => ['--deny', rule]),
      '--rules', GROK_PACE,
      // O padrão dele é o alto, que chega a pensar por mais de um minuto entre dois toques.
      '--reasoning-effort', 'low',
      '--json-schema', JSON.stringify(schema),
      ...(thread ? ['--resume', thread] : []),
    ],
    reader: () => {
      const log = grokLogReader()
      return (line, at) => {
        const event: ClaudeEvent = JSON.parse(line)
        const entries = log(event, at)
        const failed = event.type === 'result' && event.is_error === true
        return {
          thread: event.type === 'system' && event.subtype === 'init' ? event.session_id : undefined,
          entries,
          failure: failed ? entries[0]?.text : undefined,
          outage: failed && /"http_status":\s*5\d\d|\(5\d\d\)/.test(event.errors?.join(' ') ?? ''),
          report: event.type === 'result' ? event.structured_output : undefined,
        }
      }
    },
  },
}
