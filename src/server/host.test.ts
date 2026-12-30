import { spawn } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'
import { expect, it } from 'vitest'
import { commandLine, env, kill } from '@/server/host'

const isAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

it('mantém um único PATH, com a pasta do Node', () => {
  const names = Object.keys(env()).filter((name) => name.toUpperCase() === 'PATH')
  expect(names).toEqual(['PATH'])
  expect(env().PATH?.split(path.delimiter)).toContain(path.dirname(process.execPath))
})

it('reconhece o processo pelos argumentos e o encerra com o que ele abriu', async () => {
  const script = `const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 500)'], { stdio: 'ignore' })
    console.log(child.pid); setInterval(() => {}, 500)`
  const parent = spawn(process.execPath, ['-e', script, 'sessao-de-teste'], { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] })
  const [output] = await once(parent.stdout, 'data')
  const child = Number(String(output))
  expect(await commandLine(parent.pid!)).toContain('sessao-de-teste')
  const closed = once(parent, 'close')
  kill(parent.pid!, true)
  await closed
  await expect.poll(() => isAlive(child), { timeout: 5000 }).toBe(false)
}, 20_000)
