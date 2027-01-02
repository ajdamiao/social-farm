/** As IAs que podem conduzir uma sessão. `setup` é a palavra que `pnpm configurar` aceita. */
export const agents = {
  codex: { name: 'GPT', setup: 'gpt' },
  claude: { name: 'Claude', setup: 'claude' },
} as const

export type AgentId = keyof typeof agents

/** Apelidos que o Claude Code aceita em `--model`: cada um abre a versão mais nova. Em `default`, quem escolhe é o Claude Code. */
export const claudeModels = {
  default: 'Padrão',
  fable: 'Fable',
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
} as const

export type ClaudeModel = keyof typeof claudeModels

export const claudeModelIds = Object.keys(claudeModels) as ClaudeModel[]

export const claudeModelOptions = claudeModelIds.map((value) => ({ value, label: claudeModels[value] }))

/** A IA com o modelo escolhido, como `Claude Opus`. O GPT não usa essa escolha. */
export const agentLabel = (agent: AgentId, model: ClaudeModel = 'default'): string =>
  agent === 'claude' && model !== 'default' ? `${agents.claude.name} ${claudeModels[model]}` : agents[agent].name

export const agentIds = Object.keys(agents) as AgentId[]

/** O que falta para usar cada IA neste computador. Vazio quando ela está pronta. */
export type AgentProblems = Record<AgentId, string>
