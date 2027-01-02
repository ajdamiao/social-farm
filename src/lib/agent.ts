/** As IAs que podem conduzir uma sessão. `setup` é a palavra que `pnpm configurar` aceita. */
export const agents = {
  codex: { name: 'GPT', setup: 'gpt' },
  claude: { name: 'Claude', setup: 'claude' },
  grok: { name: 'Grok', setup: 'grok' },
} as const

export type AgentId = keyof typeof agents

/** O que o Claude Code aceita em `--model`: o apelido abre a versão mais nova, e o nome completo fixa uma versão. Em `default`, quem escolhe é o Claude Code. */
export const claudeModels = {
  default: 'Padrão',
  fable: 'Fable',
  opus: 'Opus',
  'claude-opus-4-8': 'Opus 4.8',
  'claude-opus-4-7': 'Opus 4.7',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
} as const

export type ClaudeModel = keyof typeof claudeModels

export const claudeModelIds = Object.keys(claudeModels) as ClaudeModel[]

export const claudeModelOptions = claudeModelIds.map((value) => ({ value, label: claudeModels[value] }))

/** A IA com o modelo escolhido, como `Claude Opus`. O GPT e o Grok não usam essa escolha. */
export const agentLabel = (agent: AgentId, model: ClaudeModel = 'default'): string =>
  agent === 'claude' && model !== 'default' ? `${agents.claude.name} ${claudeModels[model]}` : agents[agent].name

export const agentIds = Object.keys(agents) as AgentId[]

/** O que falta para usar cada IA neste computador. Vazio quando ela está pronta. */
export type AgentProblems = Record<AgentId, string>
