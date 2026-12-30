// Confere o que o painel precisa neste computador e ajuda a instalar o que falta.
// Uso: pnpm configurar [iphone|android]. Sem o nome, confere o iPhone no Mac e o Android nos outros sistemas.
// No terminal, pergunta antes de cada passo. Sem terminal (um agente, por exemplo), só mostra o que fazer.
import './alias.mjs'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const { latestBatch } = await import('../src/server/iphone-runner.ts')
const { codexCommand, env } = await import('../src/server/host.ts')
const { findAndroid } = await import('../src/server/android.ts')

const CODEX_INSTALL = 'npm install -g @openai/codex'
const IPH_INSTALL = 'curl -fsSL https://raw.githubusercontent.com/HyunSeob/iphone-cli/main/install.sh | sh'
const ADB_INSTALL = {
  darwin: 'brew install --cask android-platform-tools',
  win32: 'winget install --id Google.PlatformTools --exact',
}[process.platform] ?? 'sudo apt install adb'
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)

// O mesmo PATH da fila: se funciona aqui, funciona no painel.
const read = (command, args) => {
  const { status, stdout } = spawnSync(command, args, { env: env(), encoding: 'utf8', timeout: 20_000, windowsHide: true })
  return { ok: status === 0, stdout: stdout ?? '' }
}

const codex = (...args) => {
  const [file, ...first] = codexCommand()
  return read(file, [...first, ...args]).ok
}

const ok = (text) => console.log(`✓ ${text}`)
const missing = (text, command) => console.log(`✗ ${text}\n  Rode: ${command}`)

const confirm = async (question) => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await terminal.question(`  ${question} [S/n] `)).trim().toLowerCase()
    return ['', 's', 'sim'].includes(answer)
  } finally {
    terminal.close()
  }
}

/** Se faltar, oferece o comando e confere de novo. Sem comando, só explica o que fazer. */
const ensure = async ({ check, ready, problem, command, question }) => {
  if (await check()) {
    ok(ready)
    return true
  }
  if (!command) {
    console.log(`✗ ${typeof problem === 'function' ? await problem() : problem}`)
    return false
  }
  missing(problem, command)
  if (!interactive || !(await confirm(question))) return false
  spawnSync(command, { env: env(), stdio: 'inherit', shell: true })
  if (await check()) {
    ok(ready)
    return true
  }
  console.log(`✗ Ainda não deu certo. Confira a mensagem acima e rode "pnpm configurar" de novo.`)
  return false
}

const phoneReady = () => {
  const { stdout } = read('iph', ['devices'])
  if (!stdout.trim().startsWith('{')) return false
  return (JSON.parse(stdout).devices ?? []).some((device) => device.ready)
}

const androidProblem = async () => {
  try {
    await findAndroid(env())
    return null
  } catch (error) {
    return error.message
  }
}

const codexSteps = [
  {
    check: () => codex('--version'),
    ready: 'Codex CLI instalado',
    problem: 'O Codex CLI não está instalado.',
    command: CODEX_INSTALL,
    question: 'Instalar agora?',
  },
  {
    check: () => codex('login', 'status'),
    ready: 'Codex conectado à sua conta',
    problem: 'O Codex ainda não está conectado à sua conta.',
    command: 'codex login',
    question: 'Entrar agora? O navegador vai abrir.',
  },
]

const iphoneSteps = [
  {
    check: () => read('iph', ['--version']).ok,
    ready: 'iPhone CLI (iph) instalado',
    problem: 'O iPhone CLI (iph) não está instalado.',
    command: IPH_INSTALL,
    question: 'Baixar e instalar agora?',
  },
  {
    check: phoneReady,
    ready: 'iPhone pronto',
    problem: 'Nenhum iPhone pronto. Conecte o cabo, desbloqueie e toque em Confiar.',
    command: 'iph setup --human',
    question: 'Preparar o iPhone agora?',
  },
]

const androidSteps = [
  {
    check: () => read('adb', ['version']).ok,
    ready: 'adb instalado',
    problem: 'O adb, que controla o Android, não está instalado.',
    command: ADB_INSTALL,
    question: 'Instalar agora?',
  },
  {
    check: async () => !(await androidProblem()),
    ready: 'Android pronto',
    problem: androidProblem,
  },
]

const main = async () => {
  const device = process.argv[2] ?? (process.platform === 'darwin' ? 'iphone' : 'android')
  if (!['iphone', 'android'].includes(device)) {
    console.log('✗ Use "pnpm configurar iphone" ou "pnpm configurar android".')
    return false
  }
  if (device === 'iphone' && process.platform !== 'darwin') {
    console.log('✗ As sessões no iPhone precisam de um Mac. Neste computador, use "pnpm configurar android".')
    return false
  }
  // O preparo do iPhone envia gestos e atrapalharia uma sessão em andamento.
  if (latestBatch()?.active) {
    console.log('✗ Há uma fila rodando no celular. Espere terminar ou pare a fila no painel.')
    return false
  }
  for (const step of [...codexSteps, ...(device === 'android' ? androidSteps : iphoneSteps)]) if (!(await ensure(step))) return false
  return true
}

if (await main()) console.log('\nTudo pronto. Rode "pnpm dev" e abra http://127.0.0.1:4477')
else {
  console.log('\nO painel já abre com "pnpm dev". Só as sessões no celular dependem destes passos.')
  process.exitCode = 1
}
