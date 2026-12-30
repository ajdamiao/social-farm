import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-android-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', `${dir}${path.delimiter}${process.env.PATH}`)
vi.stubEnv('ANDROID_SERIAL', '')
const { getDb } = await import('@/server/db')
const { controlBatch, latestBatch, resumeBatch, startBatch } = await import('@/server/iphone-runner')
const store = await import('@/server/store')

const phone = (state: string, awake = true): void =>
  writeFileSync(path.join(dir, 'adb'), `#!/bin/sh
case "$*" in
  "devices -l") printf 'List of devices attached\\nTESTE1 ${state} model:moto_g\\n';;
  # Como nos aparelhos que não informam o bloqueio: o grep não acha nada e termina com erro.
  *mWakefulness*) case "$*" in *'|| true') ;; *) exit 1;; esac; echo 'mWakefulness=${awake ? 'Awake' : 'Asleep'}';;
esac
`, { mode: 0o700 })

let accounts: Record<'bia' | 'lia' | 'duda', number>

// Os programas falsos são scripts de shell, que o Windows não abre pelo nome.
describe.skipIf(process.platform === 'win32')('fila no Android', () => {
  beforeAll(() => {
    writeFileSync(path.join(dir, 'codex'), String.raw`#!/usr/bin/env node
const fs = require('node:fs')
if (process.argv[2] === 'login') process.exit(0)
const prompt = fs.readFileSync(0, 'utf8')
const config = process.argv[process.argv.indexOf('-c') + 1]
const [, , handle, minutes, platform, serial] = JSON.parse(config.match(/args=(\[.*\]),required/)[1])
if (serial !== 'TESTE1' || !prompt.includes('no Android apenas para @' + handle) || prompt.includes('iPhone')) process.exit(1)
const now = Date.now()
fs.writeFileSync('progress.json', JSON.stringify({ platform, handle, started: now - minutes * 60000, verifiedAt: handle === 'lia' ? undefined : now,
  likes: [], comments: [], searches: [], events: [{ at: now, message: 'Assistindo a @nina' }], warning: '' }))
fs.writeFileSync('result.json', JSON.stringify({ handle, completed: true, notes: 'ok', warning: '', videosWatched: 2, videosPartial: 0, confirmedLikes: 0 }))
`, { mode: 0o700 })
    const add = (handle: string, platform: 'tiktok' | 'instagram' = 'tiktok'): number =>
      store.insertAccount(store.insertPersona(handle, ''), handle, platform)
    accounts = { bia: add('bia'), lia: add('lia'), duda: add('duda', 'instagram') }
  })
  beforeEach(() => phone('device'))
  afterAll(() => {
    getDb().close()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true })
  })
  const start = (id: number) => startBatch([id], 3, 'teste', undefined, 'android')
  const job = () => latestBatch()?.jobs[0]

  it('passa o aparelho para a ponte e registra o aquecimento', async () => {
    expect(await start(accounts.bia)).toMatchObject({ device: 'android', serial: 'TESTE1' })
    await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 6000 })
    expect(job()).toMatchObject({ status: 'done', detail: expect.stringContaining('3 min') })
  }, 10_000)

  it('não conclui sem conferir o perfil no fim', async () => {
    await start(accounts.lia)
    await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 6000 })
    expect(job()).toMatchObject({ status: 'failed', detail: 'O perfil do TikTok não foi confirmado no fim da sessão.' })
  }, 10_000)

  it('recusa Instagram, aparelho sem permissão e tela apagada', async () => {
    await expect(start(accounts.duda)).rejects.toThrow('ainda não funcionam no Android')
    phone('unauthorized')
    await expect(start(accounts.bia)).rejects.toThrow('permitir a depuração USB')
    phone('device', false)
    await start(accounts.bia)
    await vi.waitFor(() => expect(job()?.detail).toContain('tela do Android está apagada'), { timeout: 6000 })
    controlBatch(latestBatch()!.id, 'stop')
    await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 6000 })
  }, 15_000)

  it('abre uma fila só quando o pedido de retomar chega duas vezes', async () => {
    phone('device', false)
    await start(accounts.lia)
    controlBatch(latestBatch()!.id, 'stop')
    await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 6000 })
    const { id } = latestBatch()!
    const results = await Promise.allSettled([resumeBatch(id), resumeBatch(id)])
    expect(results.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected'])
    controlBatch(id, 'stop')
    await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 6000 })
  }, 15_000)
})
