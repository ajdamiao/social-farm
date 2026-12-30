// O que a fila precisa de cada celular fora da ponte: conferir, capturar a tela e voltar ao início.
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { PhoneBatch, PhoneDevice } from '@/lib/iphone'
import { type Platform, platforms } from '@/lib/platform'
import { androidProblem, captureAndroid, findAndroid, leaveAndroidApp } from '@/server/android'
import { env } from '@/server/host'

const run = promisify(execFile)

/** O celular de uma fila. No Android, o número de série garante que a fila não troque de aparelho no meio. */
export type PhoneTarget = Pick<PhoneBatch, 'device' | 'serial'>

/** Confere os programas e devolve o aparelho que a fila vai usar. */
export const findPhone = async (device: PhoneDevice): Promise<PhoneTarget> => {
  if (device === 'android') return { device, serial: (await findAndroid(env())).serial }
  if (process.platform === 'win32') throw Error('As sessões no iPhone precisam de um Mac. Neste computador, use um Android.')
  try {
    await run('iph', ['--version'], { env: env(), timeout: 5000 })
  } catch {
    throw Error('O iPhone CLI (iph) não está instalado neste Mac. Rode pnpm configurar na pasta do projeto.')
  }
  return { device }
}

const iphoneProblem = async (): Promise<string | null> => {
  let output = ''
  try {
    output = (await run('iph', ['read'], { env: env(), timeout: 30_000, maxBuffer: 4_000_000 })).stdout
  } catch (error) {
    // O iph termina com erro também quando a leitura só demorou, e explica no stdout.
    output = error instanceof Error && 'stdout' in error ? String(error.stdout) : ''
  }
  const slow = 'O iPhone não respondeu. Confira o cabo e o desbloqueio.'
  if (!output.trim().startsWith('{')) return slow
  const state: { ok?: boolean; outcome?: string; request_id?: unknown; error?: { code?: string; message?: string } } = JSON.parse(output)
  // Uma leitura lenta é do app na tela. O agente se recupera ao abrir o app.
  if (state.ok !== false || state.outcome === 'pending' || state.request_id != null || state.error?.code === 'ax_timeout') return null
  return state.error?.message ? `${slow} ${state.error.message}`.slice(0, 500) : slow
}

/** Motivo para não começar: celular desconectado, apagado ou bloqueado. */
export const phoneProblem = ({ serial }: PhoneTarget): Promise<string | null> =>
  serial ? androidProblem(serial, env()) : iphoneProblem()

const captureIphone = async (timeout: number): Promise<Buffer<ArrayBuffer>> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ugc-tela-'))
  try {
    const file = path.join(directory, 'tela.png')
    await run('iph', ['screenshot', '-o', file], { env: env(), timeout })
    return await readFile(file)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export const capturePhone = ({ serial }: PhoneTarget, timeout: number): Promise<Buffer<ArrayBuffer>> =>
  serial ? captureAndroid(serial, env(), timeout) : captureIphone(timeout)

/** Volta ao início só se o app da sessão ainda estiver aberto na frente. */
export const leaveApp = async ({ serial }: PhoneTarget, platform: Platform): Promise<void> => {
  if (serial) return leaveAndroidApp(serial, platform, env())
  const { stdout } = await run('iph', ['read'], { env: env(), timeout: 8000, maxBuffer: 4_000_000 })
  const app = JSON.parse(stdout).apps?.[0]
  const expected = platforms[platform]
  if (app?.bundle_id ? app.bundle_id === expected.bundle : app?.name === expected.name)
    await run('iph', ['button', 'home'], { env: env(), timeout: 8000 })
}
