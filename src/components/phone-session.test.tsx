// @vitest-environment jsdom
import '@/test/dom'
import { screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneQueueProvider } from '@/components/phone-queue'
import { StartPhoneSession } from '@/components/phone-session'
import { type PhoneAccount, defaultPrompt } from '@/lib/iphone'
import { renderAt } from '@/test/render-at'

const accounts: PhoneAccount[] = [
  { id: 1, platform: 'tiktok', handle: 'ana', reason: '', today: 0 },
  { id: 2, platform: 'instagram', handle: 'bia', reason: 'Aviso recente', today: 0 },
  { id: 3, platform: 'instagram', handle: 'duda', reason: '', today: 1 },
]
const refusal = (error: string): Response => Response.json({ error }, { status: 409 })

// Nada aqui chega ao celular: só importa o que a janela pede e como mostra a resposta.
const start = vi.fn<(command: unknown) => Response>()
const check = vi.fn<(device: string | null) => Response>()

const open = async (): Promise<UserEvent> => {
  const user = userEvent.setup()
  renderAt(<PhoneQueueProvider><StartPhoneSession accounts={accounts} /></PhoneQueueProvider>, '/aquecimento')
  await user.click(screen.getByRole('button', { name: 'Iniciar sessão' }))
  return user
}
const account = (name: string): HTMLElement => screen.getByRole('checkbox', { name: new RegExp(name) })
const minimum = (): HTMLElement => screen.getByRole('spinbutton', { name: /Mínimo/ })
const maximum = (): HTMLElement => screen.getByRole('spinbutton', { name: /Máximo/ })
const fixed = (): HTMLElement => screen.getByRole('checkbox', { name: 'Tempo fixo' })
const lowerThumb = (): HTMLElement => screen.getByRole('slider', { name: /Mínimo/ })
const upperThumb = (): HTMLElement => screen.getByRole('slider', { name: /Máximo/ })

describe('sessão no celular', () => {
  beforeEach(() => {
    start.mockReset().mockImplementation(() => Response.json({ batch: null }))
    check.mockReset().mockImplementation(() => Response.json({ batch: null }))
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (init.method === 'POST') return start(JSON.parse(String(init.body)))
      return path.includes('check') ? check(new URL(path, 'http://localhost').searchParams.get('device')) : Response.json({ batch: null })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('marca todas as contas livres de uma vez', async () => {
    const user = await open()
    expect(await screen.findByText('Codex CLI e celular prontos')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Selecione as contas' })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    expect(screen.getByRole('group', { name: 'Contas (2)' })).toBeVisible()
    expect(account('bia')).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Iniciar 2 sessões' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(screen.getByRole('button', { name: 'Selecione as contas' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('roda na ordem em que as contas foram marcadas e fecha ao começar', async () => {
    const user = await open()
    await user.click(account('Instagram · @duda'))
    await user.click(account('TikTok · @ana'))
    await user.click(await screen.findByRole('button', { name: 'Iniciar 2 sessões' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(start.mock.calls).toEqual([[{ action: 'start', device: 'iphone', ids: [3, 1], minutes: 10, maxMinutes: 15, prompt: defaultPrompt }]])
  })

  it('permite testar exatamente 3 minutos com tempo fixo', async () => {
    const user = await open()
    await user.click(account('ana'))
    await user.click(fixed())
    expect(screen.getAllByRole('slider')).toHaveLength(1)
    const minutes = screen.getByRole('spinbutton', { name: 'Minutos por conta' })
    await user.clear(minutes)
    await user.type(minutes, '3')
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '3')
    expect(screen.getByText('3 min de navegação')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Iniciar 1 sessão' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith({ action: 'start', device: 'iphone', ids: [1], minutes: 3, maxMinutes: '', prompt: defaultPrompt }))
  })

  it('move cada controle de minuto em minuto e mantém pelo menos 1 minuto de diferença', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    await user.click(minimum())
    await user.tab()
    expect(lowerThumb()).toHaveFocus()
    await user.keyboard('{Home}{ArrowRight}{ArrowRight}')
    expect(minimum()).toHaveValue(3)
    await user.tab()
    expect(upperThumb()).toHaveFocus()
    await user.keyboard('{Home}{ArrowLeft}')
    expect(maximum()).toHaveValue(4)
    await user.tab({ shift: true })
    await user.keyboard('{ArrowRight}')
    expect(minimum()).toHaveValue(3)
    expect(screen.getByText('6 a 8 min de navegação')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Iniciar 2 sessões' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith({ action: 'start', device: 'iphone', ids: [1, 3], minutes: 3, maxMinutes: 4, prompt: defaultPrompt }))
  })

  it('amplia a escala na ponta e permite digitar valores maiores', async () => {
    const user = await open()
    await user.click(minimum())
    await user.tab()
    await user.tab()
    const end = Number(upperThumb().getAttribute('max'))
    await user.keyboard('{End}{ArrowRight}')
    expect(maximum()).toHaveValue(end + 1)
    await user.clear(maximum())
    await user.type(maximum(), '601')
    expect(upperThumb()).toHaveAttribute('aria-valuenow', '601')
    await user.click(fixed())
    await user.click(fixed())
    expect(maximum()).toHaveValue(601)
  })

  it('recusa extremos iguais e permite corrigir pelo mínimo', async () => {
    const user = await open()
    await user.click(account('ana'))
    await user.clear(maximum())
    await user.type(maximum(), '10')
    await user.click(screen.getByRole('button', { name: 'Iniciar 1 sessão' }))
    expect(await screen.findByText('O máximo deve ser pelo menos 1 minuto maior que o mínimo.')).toBeVisible()
    expect(screen.queryByText(/min de navegação/)).toBeNull()
    expect(start).not.toHaveBeenCalled()
    await user.clear(minimum())
    await user.type(minimum(), '3')
    await waitFor(() => expect(maximum()).toBeValid())
    expect(screen.getByText('3 a 10 min de navegação')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Iniciar 1 sessão' }))
    await waitFor(() => expect(start).toHaveBeenCalledOnce())
  })

  it('não transforma o máximo apagado em tempo fixo sem a escolha do usuário', async () => {
    const user = await open()
    await user.click(account('ana'))
    await user.clear(maximum())
    await user.click(screen.getByRole('button', { name: 'Iniciar 1 sessão' }))
    expect(await screen.findByText('Informe a duração em minutos.')).toBeVisible()
    expect(fixed()).not.toBeChecked()
    expect(start).not.toHaveBeenCalled()
  })

  it('mostra a recusa do painel e mantém a seleção', async () => {
    start.mockImplementation(() => refusal('O iPhone já está em uso.'))
    const user = await open()
    await user.click(account('ana'))
    await user.click(await screen.findByRole('button', { name: 'Iniciar 1 sessão' }))
    expect(await screen.findByText('O iPhone já está em uso.')).toBeVisible()
    expect(account('ana')).toBeChecked()
  })

  it('fica travada sem o Codex conectado, inclusive para a tecla Enter', async () => {
    check.mockImplementation(() => refusal('Entre no Codex CLI pelo terminal.'))
    const user = await open()
    expect(await screen.findByText('Entre no Codex CLI pelo terminal.')).toBeVisible()
    expect(screen.getByText('Conexão indisponível')).toBeVisible()
    await user.click(account('ana'))
    expect(screen.getByRole('button', { name: 'Iniciar 1 sessão' })).toHaveAttribute('aria-disabled', 'true')
    await user.type(minimum(), '{Enter}')
    expect(start).not.toHaveBeenCalled()
  })

  it('troca para o Android, confere o aparelho e tira as contas do Instagram', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    await user.click(screen.getByRole('button', { name: 'Android' }))
    expect(screen.getByRole('group', { name: 'Contas (1)' })).toBeVisible()
    expect(account('duda')).not.toBeChecked()
    expect(screen.getByText('Instagram indisponível no Android')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Iniciar 1 sessão' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith({
      action: 'start', device: 'android', ids: [1], minutes: 10, maxMinutes: 15, prompt: defaultPrompt,
    }))
    expect(check.mock.calls).toEqual([['iphone'], ['android']])
  })
})
