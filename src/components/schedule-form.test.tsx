// @vitest-environment jsdom
import '@/test/dom'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentProblems } from '@/lib/agent'
import type { Schedule } from '@/lib/schedule'
import type { AgendaDevice } from '@/server/screens'
import { renderAt } from '@/test/render-at'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-janela-'))
process.env.UGC_DATA_DIR = dir

// A conferência de verdade chamaria o GPT e o Claude instalados neste Mac.
const connections: AgentProblems = { codex: '', claude: '' }
vi.mock('@/server/iphone-runner', async (original) => ({
  ...await original<typeof import('@/server/iphone-runner')>(), checkAgents: async () => ({ ...connections }),
}))
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { latestBatch } = await import('@/server/iphone-runner')
const { connectPanelServer } = await import('@/test/panel-server')
const { ScheduleDialog } = await import('@/components/schedule-form')

const [first] = store.listDevices()
const phone = first!.id
const otherPhone = store.insertDevice({ name: 'iPhone 11', system: 'ios', serial: 'SERIE-FICTICIA' })
const account = (handle: string, device = phone): number => store.insertAccount(store.insertPersona(handle, ''), handle, 'tiktok', device)
const clara = account('clara.dicas')
const nina = account('nina.organiza')
const bia = account('bia.viaja')
const ana = account('ana.fit', otherPhone)

const device = (id: number, name: string, accounts: [number, string, string?][]): AgendaDevice => ({
  id, name, system: 'ios', serial: null, connected: id === phone, problem: null,
  accounts: accounts.map(([accountId, handle, reason = '']) => (
    { id: accountId, platform: 'tiktok', handle, reason, today: 0, device: { id, name, system: 'ios', serial: null } }
  )),
})
const devices = [
  device(phone, 'iPhone 16', [[clara, 'clara.dicas'], [nina, 'nina.organiza', 'Limite diário'], [bia, 'bia.viaja', 'Já aquecida']]),
  device(otherPhone, 'iPhone 11', [[ana, 'ana.fit']]),
]

const open = async (schedule?: Schedule, schedules: Schedule[] = [], list = devices): Promise<UserEvent> => {
  const user = userEvent.setup()
  renderAt(<ScheduleDialog schedule={schedule} schedules={schedules} devices={list} trigger={<button type="button">Abrir</button>} />)
  await user.click(screen.getByRole('button', { name: 'Abrir' }))
  return user
}
const day = (name: string): HTMLElement => screen.getByRole('button', { name })
const pressed = (): string[] => ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].filter((name) => day(name).getAttribute('aria-pressed') === 'true')
const profile = (handle: string): HTMLElement => screen.getByRole('checkbox', { name: new RegExp(handle) })
// O campo de hora não aceita digitação tecla a tecla no jsdom.
const typeTime = (time: string): boolean => fireEvent.change(screen.getByLabelText('Novo horário'), { target: { value: time } })
const addTime = async (user: UserEvent, time: string): Promise<void> => {
  typeTime(time)
  await user.click(screen.getByRole('button', { name: 'Adicionar' }))
}
const save = (user: UserEvent): Promise<void> => user.click(screen.getByRole('button', { name: 'Salvar agendamento' }))
const closed = (): Promise<void> => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const summary = (): HTMLElement => screen.getByRole('status')
const tab = (name: 'Dias e perfis' | 'Configurações'): HTMLElement => screen.getByRole('tab', { name: new RegExp(name) })
const settings = (user: UserEvent): Promise<void> => user.click(tab('Configurações'))
const existing = (change: Partial<Schedule> = {}): Schedule => {
  const id = store.insertSchedule({
    deviceId: otherPhone, days: [0, 1, 2, 3, 4, 5, 6], times: ['12:30', '20:00'], accountIds: [ana], agent: 'claude',
    minutes: 20, maxMinutes: null, late: 'skip', notify: false, stopWhenWarm: false, ...change,
  })
  return store.getSchedule(id)!
}

describe('janela de agendamento', () => {
  connectPanelServer()

  beforeEach(() => {
    getDb().exec('DELETE FROM schedules')
    Object.assign(connections, { codex: '', claude: '' })
    for (const id of [clara, nina, bia]) store.setAccountDevice(id, phone)
  })

  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true })
  })

  it('salva com o que já vem marcado: dias úteis, 09:00 e os perfis que ainda aquecem', async () => {
    const user = await open()
    expect(screen.getByRole('dialog', { name: 'Novo agendamento' })).toBeVisible()
    expect(pressed()).toEqual(['Seg', 'Ter', 'Qua', 'Qui', 'Sex'])
    expect(screen.getByRole('radio', { name: /iPhone 16/ })).toBeChecked()
    expect([profile('clara.dicas'), profile('nina.organiza'), profile('bia.viaja')].map((box) => box.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false'])
    expect(summary()).toHaveTextContent('De segunda a sexta, às 09:00')
    expect(summary()).toHaveTextContent(/Próximas: .+ 09:00 · .+ · iPhone 16/)
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{
      deviceId: phone, days: [1, 2, 3, 4, 5], times: ['09:00'], accountIds: [clara, nina], agent: 'codex', minutes: 10, maxMinutes: 15,
      late: 'wait', notify: true, stopWhenWarm: true, enabled: true,
    }])
  })

  it('escolhe os dias um a um ou pelos atalhos e exige pelo menos um', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Fim de semana' }))
    expect(pressed()).toEqual(['Sáb', 'Dom'])
    expect(summary()).toHaveTextContent('Sábado e domingo, às 09:00')
    await user.click(screen.getByRole('button', { name: 'Todos' }))
    expect(pressed()).toHaveLength(7)
    expect(summary()).toHaveTextContent('Todos os dias, às 09:00')
    await user.click(screen.getByRole('button', { name: 'Dias úteis' }))
    await user.click(day('Ter'))
    await user.click(day('Qui'))
    await user.click(day('Dom'))
    expect(summary()).toHaveTextContent('Segunda, quarta, sexta e domingo, às 09:00')
    for (const name of pressed()) await user.click(day(name))
    expect(summary()).toHaveTextContent('Escolha os dias')
    await save(user)
    expect(await screen.findByText('Escolha pelo menos um dia.')).toBeVisible()
    expect(store.listSchedules()).toEqual([])
    await user.click(day('Sáb'))
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{ days: [6] }])
  })

  it('adiciona horários em ordem, com o botão ou com Enter, e não repete', async () => {
    const user = await open()
    const add = screen.getByRole('button', { name: 'Adicionar' })
    expect(add).toBeDisabled()
    await addTime(user, '20:00')
    expect(screen.getByLabelText('Novo horário')).toHaveValue('')
    typeTime('15:00')
    await user.type(screen.getByLabelText('Novo horário'), '{Enter}')
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(summary()).toHaveTextContent('De segunda a sexta, às 09:00, 15:00 e 20:00')
    expect(screen.queryByText(/no máximo 2 vezes por dia/)).toBeVisible()
    typeTime('15:00')
    expect(add).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Remover 09:00' }))
    expect(screen.queryByText(/no máximo 2 vezes por dia/)).toBeNull()
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{ times: ['15:00', '20:00'] }])
  })

  it('ignora Enter sem horário novo e as outras teclas, sem salvar', async () => {
    const user = await open()
    const input = screen.getByLabelText('Novo horário')
    await user.type(input, '{Enter}')
    typeTime('09:00')
    await user.type(input, '{Enter}')
    expect(screen.getAllByRole('button', { name: /^Remover/ })).toHaveLength(1)
    typeTime('15:00')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(screen.queryByRole('button', { name: 'Remover 15:00' })).toBeNull()
    expect(input).toHaveValue('15:00')
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(store.listSchedules()).toEqual([])
  })

  it('exige pelo menos um horário', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Remover 09:00' }))
    expect(summary()).toHaveTextContent('Adicione um horário')
    await save(user)
    expect(await screen.findByText('Adicione pelo menos um horário.')).toBeVisible()
    expect(store.listSchedules()).toEqual([])
  })

  it('mostra quem fica de fora, conta só quem roda e marca ou limpa todos', async () => {
    const user = await open()
    const group = screen.getByRole('group', { name: /Celular e perfis/ })
    expect(group).toHaveTextContent('2 perfis')
    expect(within(group).getByText('Já aquecida · fica de fora')).toBeVisible()
    expect(within(group).getByText('Já fez 2 sessões hoje')).toBeVisible()
    await user.click(profile('bia.viaja'))
    expect(group).toHaveTextContent('2 de 3 rodam')
    await user.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(summary()).toHaveTextContent('Nenhum perfil para rodar agora')
    await save(user)
    expect(await screen.findByText('Selecione pelo menos um perfil.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Selecionar todos' }))
    await user.click(profile('nina.organiza'))
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{ accountIds: [clara, bia] }])
  })

  it('troca os perfis quando o celular muda', async () => {
    const user = await open()
    await user.click(screen.getByRole('radio', { name: /iPhone 11/ }))
    expect(screen.getByRole('radio', { name: /iPhone 11/ })).toHaveAccessibleName(/1 perfil · desconectado/)
    expect(screen.queryByRole('checkbox', { name: /clara.dicas/ })).toBeNull()
    expect(profile('ana.fit')).toBeChecked()
    expect(summary()).toHaveTextContent('seg 09:00 · iPhone 11')
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{ deviceId: otherPhone, accountIds: [ana] }])
  })

  it('com um celular só, mostra direto os perfis; sem contas, diz onde marcar', async () => {
    const user = await open(undefined, [], [devices[0]!])
    expect(screen.queryByRole('radio', { name: /iPhone 16/ })).toBeNull()
    expect(screen.getByRole('group', { name: /^Perfis/ })).toBeVisible()
    expect(summary()).not.toHaveTextContent('iPhone 16')
    await user.keyboard('{Escape}')
    await closed()
  })

  it('avisa quando o celular escolhido não tem contas', async () => {
    const user = await open(undefined, [], [...devices, device(99, 'Reserva', [])])
    await user.click(screen.getByRole('radio', { name: /Reserva/ }))
    expect(screen.getByText('Nenhuma conta neste celular. Marque as contas dele em Aparelhos.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Selecionar todos' })).toBeDisabled()
  })

  it('sem nenhum celular com contas, abre vazia e não salva', async () => {
    const user = await open(undefined, [], [])
    expect(screen.queryByRole('radio', { name: /iPhone/ })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /TikTok/ })).toBeNull()
    expect(summary()).toHaveTextContent('Nenhum perfil para rodar agora')
    await save(user)
    expect(await screen.findByText('Selecione pelo menos um perfil.')).toBeVisible()
    expect(store.listSchedules()).toEqual([])
  })

  it('começa no primeiro celular quando nenhum tem contas', async () => {
    await open(undefined, [], [device(98, 'Sem contas', []), device(99, 'Reserva', [])])
    expect(screen.getByRole('radio', { name: /Sem contas/ })).toBeChecked()
    expect(screen.getByText('Nenhuma conta neste celular. Marque as contas dele em Aparelhos.')).toBeVisible()
  })

  it('guarda as opções menos usadas na aba Configurações, com o resumo delas à vista, e salva o que for mudado', async () => {
    const user = await open()
    expect(tab('Dias e perfis')).toHaveAttribute('aria-selected', 'true')
    expect(summary()).toHaveTextContent('GPT · 10 a 15 min por conta · espera até 30 min')
    expect(screen.queryByRole('radio', { name: 'Claude' })).toBeNull()
    await settings(user)
    expect(tab('Configurações')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('button', { name: 'Seg' })).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'Claude' }))
    await user.clear(screen.getByRole('spinbutton', { name: /Mínimo/ }))
    await user.type(screen.getByRole('spinbutton', { name: /Mínimo/ }), '12')
    await user.clear(screen.getByRole('spinbutton', { name: /Máximo/ }))
    await user.click(screen.getByRole('combobox', { name: 'Se o horário passar' }))
    await user.click(await screen.findByRole('option', { name: 'Pular a execução' }))
    await user.click(screen.getByRole('checkbox', { name: 'Avisar no Mac se falhar ou for perdida' }))
    await user.click(screen.getByRole('checkbox', { name: 'Encerrar quando todos os perfis aquecerem' }))
    expect(summary()).toHaveTextContent('Claude · 12 min por conta · pula se atrasar')
    // O que foi marcado em uma aba continua lá ao voltar da outra.
    await user.click(tab('Dias e perfis'))
    expect(pressed()).toHaveLength(5)
    expect(screen.queryByRole('radio', { name: 'Claude' })).toBeNull()
    await settings(user)
    expect(screen.getByRole('radio', { name: 'Claude' })).toBeChecked()
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{ agent: 'claude', minutes: 12, maxMinutes: null, late: 'skip', notify: false, stopWhenWarm: false }])
  })

  describe('IA conectada', () => {
    const NO_GPT = 'O GPT não está pronto neste Mac. Rode pnpm configurar gpt na pasta do projeto.'
    const NO_CLAUDE = 'O Claude não está pronto neste Mac. Rode pnpm configurar claude na pasta do projeto.'
    const lastQueue = (agent: string): void => {
      latestBatch()
      getDb().prepare('INSERT INTO phone_batches VALUES (?,0,?,?)').run('fila-anterior', Date.now(), JSON.stringify({ id: 'fila-anterior', agent, jobs: [{ id: 'conta', status: 'done' }], active: false }))
    }

    beforeEach(() => {
      latestBatch()
      getDb().exec('DELETE FROM phone_batches')
    })

    it('já marca o Claude para quem só conectou o Claude', async () => {
      connections.codex = NO_GPT
      const user = await open()
      await waitFor(() => expect(summary()).toHaveTextContent('Claude · 10 a 15 min'))
      expect(screen.queryByRole('alert')).toBeNull()
      await save(user)
      await closed()
      expect(store.listSchedules()).toMatchObject([{ agent: 'claude' }])
    })

    it('começa pela IA que conduziu a última fila', async () => {
      lastQueue('claude')
      await open()
      await waitFor(() => expect(summary()).toHaveTextContent('Claude · 10 a 15 min'))
    })

    it('troca para a outra quando a da última fila não está mais conectada', async () => {
      lastQueue('claude')
      connections.claude = NO_CLAUDE
      await open()
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
      expect(summary()).toHaveTextContent('GPT · 10 a 15 min')
    })

    it('avisa quando nenhuma está conectada, sem impedir de salvar', async () => {
      Object.assign(connections, { codex: NO_GPT, claude: NO_CLAUDE })
      const user = await open()
      expect(await screen.findByRole('alert')).toHaveTextContent(`${NO_GPT} Até lá, as execuções deste agendamento falham.`)
      expect(summary()).toHaveTextContent('GPT · 10 a 15 min')
      await settings(user)
      await user.click(screen.getByRole('radio', { name: 'Claude' }))
      expect(screen.getByRole('alert')).toHaveTextContent(NO_CLAUDE)
      await save(user)
      await closed()
      expect(store.listSchedules()).toMatchObject([{ agent: 'claude' }])
    })

    it('avisa ao escolher a IA que não está conectada e some ao voltar para a outra', async () => {
      connections.claude = NO_CLAUDE
      const user = await open()
      await settings(user)
      await user.click(screen.getByRole('radio', { name: 'Claude' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(NO_CLAUDE)
      await user.click(screen.getByRole('radio', { name: 'GPT' }))
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('ao editar, mantém a IA salva e só avisa que ela não está conectada', async () => {
      connections.claude = NO_CLAUDE
      const schedule = existing()
      await open(schedule, [schedule])
      expect(await screen.findByRole('alert')).toHaveTextContent(NO_CLAUDE)
      expect(summary()).toHaveTextContent('Claude · 20 min')
    })

    it('respeita a escolha feita antes de a conferência responder', async () => {
      connections.claude = NO_CLAUDE
      let release = (): void => undefined
      const held = new Promise<void>((resolve) => { release = resolve })
      const answer = fetch
      vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
        if (address.includes('check')) await held
        return answer(address, init)
      })
      const user = await open()
      await settings(user)
      await user.click(screen.getByRole('radio', { name: 'Claude' }))
      release()
      expect(await screen.findByRole('alert')).toHaveTextContent(NO_CLAUDE)
      expect(screen.getByRole('radio', { name: 'Claude' })).toBeChecked()
      vi.stubGlobal('fetch', answer)
    })

    it('descarta a resposta que chega com a janela já fechada', async () => {
      connections.codex = NO_GPT
      let release = (): void => undefined
      const held = new Promise<void>((resolve) => { release = resolve })
      const answer = fetch
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
        if (address.includes('check')) await held
        return answer(address, init)
      })
      const user = await open()
      await user.keyboard('{Escape}')
      await closed()
      release()
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(logged).not.toHaveBeenCalled()
      // Ao abrir de novo, a conferência recomeça.
      await user.click(screen.getByRole('button', { name: 'Abrir' }))
      await waitFor(() => expect(summary()).toHaveTextContent('Claude · 10 a 15 min'))
      vi.stubGlobal('fetch', answer)
      logged.mockRestore()
    })

    it('segue sem aviso quando o painel não responde à conferência', async () => {
      const answer = fetch
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
        if (address.includes('check')) throw Error('offline')
        return answer(address, init)
      })
      const user = await open()
      await waitFor(() => expect(logged).toHaveBeenCalled())
      expect(screen.queryByRole('alert')).toBeNull()
      await save(user)
      await closed()
      expect(store.listSchedules()).toMatchObject([{ agent: 'codex' }])
      vi.stubGlobal('fetch', answer)
      logged.mockRestore()
    })

    it('segue sem aviso quando o painel recusa a conferência', async () => {
      const answer = fetch
      vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => (
        address.includes('check') ? Response.json({ error: 'Acesso local necessário.' }, { status: 403 }) : answer(address, init)
      ))
      await open()
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(screen.queryByRole('alert')).toBeNull()
      expect(summary()).toHaveTextContent('GPT · 10 a 15 min')
      vi.stubGlobal('fetch', answer)
    })
  })

  it('não trava a edição quando um perfil do agendamento foi para outro celular', async () => {
    const schedule = existing({ deviceId: phone, accountIds: [clara, nina, bia], times: ['21:00'] })
    store.setAccountDevice(nina, otherPhone)
    const moved = [
      device(phone, 'iPhone 16', [[clara, 'clara.dicas'], [bia, 'bia.viaja']]),
      device(otherPhone, 'iPhone 11', [[ana, 'ana.fit'], [nina, 'nina.organiza']]),
    ]
    const user = await open(schedule, [schedule], moved)
    expect(screen.getByRole('group', { name: /Celular e perfis/ })).toHaveTextContent('2 perfis')
    expect(screen.queryByRole('checkbox', { name: /nina.organiza/ })).toBeNull()
    await save(user)
    await closed()
    expect(store.getSchedule(schedule.id)).toMatchObject({ accountIds: [clara, bia] })
  })

  it('vai sozinha para a aba que tem o erro, marca essa aba e deixa voltar para a outra', async () => {
    const user = await open()
    await settings(user)
    await user.clear(screen.getByRole('spinbutton', { name: /Máximo/ }))
    await user.type(screen.getByRole('spinbutton', { name: /Máximo/ }), '5')
    expect(summary()).toHaveTextContent('GPT · duração inválida · espera até 30 min')
    await user.click(tab('Dias e perfis'))
    expect(screen.queryByRole('img', { name: 'tem erro' })).toBeNull()
    await save(user)
    expect(await screen.findByText('O máximo deve ser pelo menos 1 minuto maior que o mínimo.')).toBeVisible()
    expect(tab('Configurações')).toHaveAttribute('aria-selected', 'true')
    expect(within(tab('Configurações')).getByRole('img', { name: 'tem erro' })).toBeVisible()
    expect(within(tab('Dias e perfis')).queryByRole('img')).toBeNull()
    expect(store.listSchedules()).toEqual([])
    // Com o erro ainda lá, dá para conferir a outra aba sem ser levado de volta.
    await user.click(tab('Dias e perfis'))
    expect(tab('Dias e perfis')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Seg' })).toBeVisible()
  })

  it('volta para a primeira aba quando o erro está nos dias, e fica onde está com erro nas duas', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Selecionar todos' }))
    await user.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    await settings(user)
    await save(user)
    expect(await screen.findByText('Selecione pelo menos um perfil.')).toBeVisible()
    expect(tab('Dias e perfis')).toHaveAttribute('aria-selected', 'true')
    expect(within(tab('Dias e perfis')).getByRole('img', { name: 'tem erro' })).toBeVisible()
    await settings(user)
    await user.clear(screen.getByRole('spinbutton', { name: /Máximo/ }))
    await user.type(screen.getByRole('spinbutton', { name: /Máximo/ }), '5')
    await save(user)
    expect(await screen.findByText('O máximo deve ser pelo menos 1 minuto maior que o mínimo.')).toBeVisible()
    expect(tab('Configurações')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('img', { name: 'tem erro' })).toHaveLength(2)
    expect(store.listSchedules()).toEqual([])
  })

  it('avisa quando um horário encosta em outro agendamento ligado e diz o que acontece', async () => {
    const other = existing()
    const paused = { ...existing({ times: ['09:00'] }), enabled: false }
    const user = await open(undefined, [other, paused])
    expect(screen.queryByRole('alert')).toBeNull()
    await addTime(user, '12:40')
    expect(screen.getByRole('alert')).toHaveTextContent('12:40 encosta em outro agendamento. A execução espera a outra terminar, por até 30 min.')
    await addTime(user, '20:00')
    expect(screen.getByRole('alert')).toHaveTextContent('12:40 e 20:00 encostam em outro agendamento.')
    await settings(user)
    await user.click(screen.getByRole('combobox', { name: 'Se o horário passar' }))
    await user.click(await screen.findByRole('option', { name: 'Pular a execução' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Se a outra ainda estiver rodando, a execução é pulada.')
    await user.click(tab('Dias e perfis'))
    await user.click(screen.getByRole('button', { name: 'Sáb' }))
    await user.click(screen.getByRole('button', { name: 'Remover 12:40' }))
    await user.click(screen.getByRole('button', { name: 'Remover 20:00' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('edita o agendamento com o que estava salvo e não acusa conflito com ele mesmo', async () => {
    const schedule = existing()
    const user = await open(schedule, [schedule])
    expect(screen.getByRole('dialog', { name: 'Editar agendamento' })).toBeVisible()
    expect(pressed()).toHaveLength(7)
    expect(screen.getByRole('radio', { name: /iPhone 11/ })).toBeChecked()
    expect(profile('ana.fit')).toBeChecked()
    expect(summary()).toHaveTextContent('Claude · 20 min por conta · pula se atrasar')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Remover 12:30' }))
    await settings(user)
    expect(screen.getByRole('spinbutton', { name: /Máximo/ })).toHaveValue(null)
    expect(screen.getByRole('checkbox', { name: 'Avisar no Mac se falhar ou for perdida' })).not.toBeChecked()
    await user.type(screen.getByRole('spinbutton', { name: /Máximo/ }), '25')
    await save(user)
    await closed()
    expect(store.listSchedules()).toMatchObject([{ id: schedule.id, times: ['20:00'], minutes: 20, maxMinutes: 25, agent: 'claude', late: 'skip' }])
  })

  it('mostra a recusa do servidor no campo dos perfis', async () => {
    const user = await open()
    store.setAccountDevice(clara, otherPhone)
    await save(user)
    expect(await screen.findByText('Um dos perfis não está mais neste celular. Abra o agendamento de novo.')).toBeVisible()
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(store.listSchedules()).toEqual([])
  })
})
