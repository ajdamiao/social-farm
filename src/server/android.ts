// Controla um Android pelo adb com os mesmos comandos e respostas que a ponte usa do iph no iPhone.
// A ponte abre este arquivo direto pelo Node: use só imports relativos ou do próprio Node.
import { execFile, execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { type Platform, platforms } from '../lib/platform.ts'

const run = promisify(execFile)
const missingAdb = 'O adb, que controla o Android, não está instalado. Rode pnpm configurar android na pasta do projeto.'
const ADB_TIMEOUT_MS = 25_000
const ADB_OUTPUT_LIMIT = 40_000_000
/** Código e compilação em `scripts/android-reader/`. Fica na pasta temporária do aparelho, sem instalar nada. */
const READER = '/data/local/tmp/social-farm-reader.jar'
// A ponte roda na pasta da conta, então o caminho parte deste arquivo.
const readerFile = (): string => fileURLToPath(new URL('../../scripts/android-reader/screen-reader.jar', import.meta.url))
const READ_COMMAND = `CLASSPATH=${READER}:/system/framework/uiautomator.jar app_process / ScreenReader`
/** Uma leitura mais velha que isto pode não corresponder mais à tela. */
const FRESH_MS = 1500

export interface Frame { x: number; y: number; w: number; h: number }

export interface AndroidElement {
  role: 'button' | 'text' | 'text_field' | 'other'
  label: string
  value: string | null
  frame: Frame
  enabled: boolean
  selected: boolean
  focused: boolean
}

export interface AndroidResult {
  ok: boolean
  value?: string
  apps?: { bundle_id: string; name: string }[]
  elements?: AndroidElement[]
  error?: { code?: string; message: string }
}

const packages: Record<Platform, readonly string[]> = {
  // O TikTok usa outro nome de pacote em alguns países da Ásia.
  tiktok: ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill'],
  instagram: ['com.instagram.android'],
}

/** Alguns botões do TikTok vêm só com um código interno no lugar do nome. */
export const unnamed = 'Botão sem nome'

const entities: Record<string, string> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }
const decode = (text: string): string =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal?: string, hex?: string, name?: string) =>
    decimal ? String.fromCodePoint(Number(decimal))
      : hex ? String.fromCodePoint(Number.parseInt(hex, 16))
        : entities[name ?? ''] ?? whole)
// O TikTok põe ícones e separadores invisíveis dentro dos textos.
const clean = (text: string): string => decode(text).replace(/[\uFFFC\u2060\u200B-\u200F\u202A-\u202E]/g, '').trim()

const roleOf = (type: string, clickable: boolean, text: string): AndroidElement['role'] => {
  // Textos colados sobre o vídeo também são EditText, mas não aceitam toque.
  if (type === 'EditText') return clickable ? 'text_field' : 'text'
  if (type === 'Button' || type === 'ImageButton' || clickable) return 'button'
  return text ? 'text' : 'other'
}

/** Converte a árvore do leitor para o formato do iph, com as posições em pontos. */
export const parseTree = (xml: string, scale: number): AndroidElement[] => {
  const elements: AndroidElement[] = []
  for (const [, source = ''] of xml.matchAll(/<node\s([^>]*?)\/?>/g)) {
    const attributes = Object.fromEntries([...source.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]))
    const text = clean(attributes.text ?? '')
    const label = (clean(attributes['content-desc'] ?? '') || text).replace(/^@\d{8,}$/, unnamed)
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (attributes.bounds ?? '').match(/-?\d+/g)?.map(Number) ?? []
    const type = attributes.class?.split('.').at(-1) ?? ''
    if (x2 <= x1 || y2 <= y1 || (!label && type !== 'EditText')) continue
    const role = roleOf(type, attributes.clickable === 'true', text)
    elements.push({
      role,
      label,
      value: role === 'text_field' ? text : null,
      frame: { x: Math.round(x1 / scale), y: Math.round(y1 / scale), w: Math.round((x2 - x1) / scale), h: Math.round((y2 - y1) / scale) },
      enabled: attributes.enabled !== 'false',
      selected: attributes.selected === 'true' || attributes.checked === 'true',
      focused: attributes.focused === 'true',
    })
  }
  return elements
}

/** Os acentos entram como tecla morta: a marca vem antes da letra. */
export const toKeystrokes = (text: string): string =>
  text.normalize('NFD').replace(/c\u0327/g, 'ç').replace(/C\u0327/g, 'Ç').replace(/([a-z])([\u0300-\u0303\u0308])/gi, '$2$1')

/** Troca a pontuação tipográfica pela do teclado e recusa o que o adb não digita. */
export const toTypeable = (text: string): string => {
  const typeable = text.normalize('NFC')
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\s+/g, ' ').trim()
  if (/[^\x20-\x7eçÇ\u0300-\u0303\u0308]/.test(toKeystrokes(typeable)))
    throw Error('O Android não digita emojis nem símbolos especiais por aqui. Use só letras, números e pontuação comum.')
  return typeable
}

/** O adb entrega o comando a um shell do aparelho, então todo texto vai entre aspas simples. */
const quote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`

const typeCommand = (text: string): string =>
  // O `input` troca "%s" por espaço; separar os dois caracteres preserva um "%s" escrito de verdade.
  toKeystrokes(text).split(/(?<=%)(?=s)/).map((part) => `input text ${quote(part.replaceAll(' ', '%s'))}`).join(' && ')

export interface AndroidDevice { serial: string; state: string; model: string }

export const parseDevices = (output: string): AndroidDevice[] =>
  output.split(/\r?\n/).slice(1).flatMap((line) => {
    const [serial, state] = line.trim().split(/\s+/)
    return serial && state ? [{ serial, state, model: (/model:(\S+)/.exec(line)?.[1] ?? serial).replaceAll('_', ' ') }] : []
  })

/** O único aparelho pronto, ou o indicado em ANDROID_SERIAL. */
export const findAndroid = async (env: NodeJS.ProcessEnv = process.env): Promise<AndroidDevice> => {
  let output: string
  try {
    output = (await run('adb', ['devices', '-l'], { env, timeout: 15_000, windowsHide: true })).stdout
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      throw Error(missingAdb)
    throw Error('O adb não respondeu. Desconecte e conecte o cabo do Android.')
  }
  const devices = parseDevices(output)
  const ready = devices.filter(({ state }) => state === 'device')
  const wanted = env.ANDROID_SERIAL
  if (wanted) {
    const device = ready.find(({ serial }) => serial === wanted)
    if (!device) throw Error('O Android indicado em ANDROID_SERIAL não está conectado.')
    return device
  }
  if (ready.length > 1) throw Error('Há mais de um Android conectado. Deixe só um ou indique qual usar em ANDROID_SERIAL.')
  if (ready[0]) return ready[0]
  throw Error(devices.some(({ state }) => state === 'unauthorized')
    ? 'O Android está conectado, mas falta permitir a depuração USB na tela dele.'
    : 'Nenhum Android conectado. Ligue o cabo e ative a Depuração USB nas opções do desenvolvedor.')
}

const adbArgs = (serial: string, args: string[]): string[] => ['-s', serial, ...args]

/** Devolve o motivo quando a tela não pode ser usada. */
export const androidProblem = async (serial: string, env: NodeJS.ProcessEnv): Promise<string | null> => {
  try {
    const { stdout } = await run('adb', adbArgs(serial, ['shell', 'dumpsys power | grep mWakefulness=; dumpsys window | grep -E "mDreamingLockscreen|isKeyguardShowing" || true']), {
      env, timeout: ADB_TIMEOUT_MS, windowsHide: true, maxBuffer: ADB_OUTPUT_LIMIT,
    })
    // Nem todo fabricante informa o bloqueio aqui. Sem a informação, a ponte ainda confere se o app está na frente.
    if (!stdout.includes('mWakefulness=Awake')) return 'A tela do Android está apagada. Acenda e desbloqueie o aparelho.'
    if (/(?:mDreamingLockscreen|isKeyguardShowing)=true/.test(stdout)) return 'O Android está bloqueado. Desbloqueie o aparelho.'
    return null
  } catch {
    return 'O Android não respondeu. Confira o cabo e o desbloqueio.'
  }
}

export const captureAndroid = async (serial: string, env: NodeJS.ProcessEnv, timeout: number): Promise<Buffer<ArrayBuffer>> => {
  const { stdout } = await run('adb', adbArgs(serial, ['exec-out', 'screencap', '-p']), {
    env, timeout, encoding: 'buffer', windowsHide: true, maxBuffer: ADB_OUTPUT_LIMIT,
  })
  return Buffer.from(stdout)
}

/** Volta ao início só se o app da sessão ainda estiver aberto na frente. */
export const leaveAndroidApp = async (serial: string, platform: Platform, env: NodeJS.ProcessEnv): Promise<void> => {
  const options = { env, timeout: 10_000, windowsHide: true, maxBuffer: ADB_OUTPUT_LIMIT }
  const { stdout } = await run('adb', adbArgs(serial, ['shell', 'dumpsys window | grep mCurrentFocus']), options)
  if (packages[platform].some((name) => stdout.includes(` ${name}/`)))
    await run('adb', adbArgs(serial, ['shell', 'input keyevent KEYCODE_HOME']), options)
}

const contains = (outer: Frame, inner: Frame): boolean =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h

/** Acha um único alvo. Um botão e o texto dentro dele contam como o mesmo. */
export const findTarget = (elements: AndroidElement[], selector: string): AndroidElement => {
  const query = /^role=(\w+)(?: label(~?)="([^"]*)")?$/.exec(selector)
  const matches = elements.filter((element) => {
    if (!element.enabled) return false
    if (!query) return element.label === selector.trim()
    const [, role, partial, label] = query
    return element.role === role &&
      (label === undefined || (partial ? element.label.includes(label) : element.label === label))
  })
  const [first, ...others] = matches.toSorted((a, b) => Number(b.role === 'button') - Number(a.role === 'button'))
  if (!first) throw Error('O controle não está mais na tela. Leia a tela de novo.')
  if (others.some(({ frame }) => !contains(first.frame, frame) && !contains(frame, first.frame)))
    throw Error('Há mais de um controle com esse nome. Leia a tela e toque por coordenadas.')
  return first
}

const failureMessage = (error: unknown): string => {
  if (!(error instanceof Error)) return 'Falha no Android.'
  if ('code' in error && error.code === 'ENOENT') return missingAdb
  // Só os erros do próprio adb trazem o stderr. A mensagem deles é o comando inteiro, que não ajuda.
  return 'stderr' in error ? 'Falha ao falar com o Android. Confira o cabo e o desbloqueio.' : error.message
}

/** Atende aos comandos do iph usados pela ponte: launch, read, tap, type, swipe, screenshot e back. */
export const createAndroid = (serial: string, platform: Platform) => {
  const adb = (...args: string[]): Buffer =>
    execFileSync('adb', adbArgs(serial, args), { timeout: ADB_TIMEOUT_MS, maxBuffer: ADB_OUTPUT_LIMIT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const shell = (command: string): string => adb('shell', command).toString('utf8')

  let screenSize: { scale: number; width: number; height: number } | undefined
  const size = () => {
    if (screenSize) return screenSize
    const last = (output: string): number[] => output.trim().split(/\r?\n/).at(-1)?.match(/\d+/g)?.map(Number) ?? []
    // Quando a pessoa muda o tamanho da tela, o valor em uso é o da última linha.
    const [width = 0, height = 0] = last(shell('wm size'))
    const [density = 0] = last(shell('wm density'))
    if (!width || !height || !density) throw Error('Não consegui ler o tamanho da tela do Android.')
    screenSize = { scale: density / 160, width, height }
    return screenSize
  }

  let readerSent = false
  let latest: { at: number; elements: AndroidElement[] } | undefined
  const read = (): AndroidResult => {
    const { scale } = size()
    if (!readerSent) adb('push', readerFile(), READER)
    readerSent = true
    const xml = adb('exec-out', READ_COMMAND).toString('utf8')
    const front = /<node\s[^>]*?package="([^"]*)"/.exec(xml)?.[1]
    if (!front) return { ok: false, error: { code: 'ax_timeout', message: 'O Android não entregou a tela a tempo.' } }
    const app = packages[platform].includes(front) ? platforms[platform] : { bundle: front, name: front }
    const elements = parseTree(xml, scale)
    latest = { at: Date.now(), elements }
    return { ok: true, apps: [{ bundle_id: app.bundle, name: app.name }], elements }
  }
  const current = (): AndroidElement[] => {
    if (latest && Date.now() - latest.at < FRESH_MS) return latest.elements
    const { elements, error } = read()
    if (!elements) throw Error(error?.message)
    return elements
  }
  const toPixels = (points: number[]): number[] => points.map((point) => Math.round(point * size().scale))

  const tap = (target: string): void => {
    const point = /^(\d+),(\d+)$/.exec(target)
    const { x, y, w, h } = point ? { x: Number(point[1]), y: Number(point[2]), w: 0, h: 0 } : findTarget(current(), target).frame
    latest = undefined
    shell(`input tap ${toPixels([x + w / 2, y + h / 2]).join(' ')}`)
  }

  const swipe = (gesture: string, duration: string): void => {
    const { scale, width, height } = size()
    const points = gesture === 'up'
      ? [width / 2, height * 0.7, width / 2, height * 0.25].map((pixels) => pixels / scale)
      : gesture.split(',').map(Number)
    if (points.length !== 4 || !points.every(Number.isFinite)) throw Error('Gesto inválido.')
    latest = undefined
    shell(`input swipe ${toPixels(points).join(' ')} ${Number(duration)}`)
  }

  const focusedField = (): AndroidElement | undefined => current().find(({ role, focused }) => focused && role === 'text_field')

  const type = (original: string, submit: boolean): AndroidResult => {
    const text = toTypeable(original)
    const command = typeCommand(text)
    if (!focusedField()) throw Error('Nenhum campo de texto em foco.')
    latest = undefined
    shell(command)
    const value = focusedField()?.value
    if (value?.toLowerCase() !== text.toLowerCase())
      return { ok: false, error: { code: 'type_not_verified', message: `O campo ficou com "${value ?? ''}". Revise o texto antes de continuar.` } }
    if (submit) {
      latest = undefined
      shell('input keyevent KEYCODE_ENTER')
    }
    return { ok: true, value }
  }

  const launch = (restart: boolean): void => {
    const installed = shell('pm list packages').split(/\r?\n/)
    const name = packages[platform].find((candidate) => installed.includes(`package:${candidate}`))
    if (!name) throw Error(`O ${platforms[platform].name} não está instalado no Android.`)
    latest = undefined
    if (restart) shell(`am force-stop ${name}`)
    const activity = shell(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${name}`).trim().split(/\r?\n/).at(-1)
    if (!activity?.startsWith(`${name}/`)) throw Error(`Não consegui abrir o ${platforms[platform].name} no Android.`)
    shell(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n ${quote(activity)}`)
  }

  return (command: string, ...args: string[]): AndroidResult => {
    const [target = ''] = args
    try {
      if (command === 'read') return read()
      if (command === 'launch') launch(args.includes('--restart'))
      else if (command === 'tap') tap(target)
      else if (command === 'type') return type(target, args.includes('--submit'))
      else if (command === 'swipe') swipe(target, args.includes('--duration') ? args[args.indexOf('--duration') + 1] ?? '220' : '220')
      else if (command === 'back') {
        latest = undefined
        shell('input keyevent KEYCODE_BACK')
      } else if (command === 'screenshot') writeFileSync(args.at(-1) ?? '', adb('exec-out', 'screencap', '-p'))
      else throw Error(`Comando desconhecido: ${command}`)
      return { ok: true }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ETIMEDOUT')
        return { ok: false, error: { code: 'ax_timeout', message: 'O Android demorou para responder.' } }
      return { ok: false, error: { message: failureMessage(error) } }
    }
  }
}
