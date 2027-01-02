// Entra na conta do Grok usada pelo painel, guardada fora de `~/.grok`.
import './alias.mjs'
import { spawnSync } from 'node:child_process'

const { agentCommand, env } = await import('../src/server/host.ts')
const { agentDrivers } = await import('../src/server/iphone-agents.ts')

const [file, ...first] = agentCommand('grok')
const { status, error } = spawnSync(file, [...first, 'login'], { env: { ...env(), ...agentDrivers.grok.env }, stdio: 'inherit' })
if (error) console.error('✗ O Grok não abriu.', error.message)
process.exitCode = status ?? 1
