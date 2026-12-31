// @vitest-environment jsdom
import '@/test/dom'
import { cleanup, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppSidebar } from '@/components/app-sidebar'
import { SyncProvider } from '@/components/sync-provider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Navigation } from '@/server/navigation'
import { renderAt } from '@/test/render-at'

const navigation: Navigation = {
  pendingToday: 2,
  personas: [
    { id: 1, name: 'Ana', portrait: null, paused: false, accountIds: [11, 12], warmup: { state: 'warming', summary: 'Aquecendo, 4 de 7 dias', progress: 4 / 7, doneToday: true } },
    { id: 2, name: 'Bia', portrait: null, paused: true, accountIds: [21], warmup: { state: 'warm', summary: 'Aquecida', progress: 1, doneToday: false } },
    { id: 3, name: 'Duda', portrait: null, paused: false, accountIds: [], warmup: null },
  ],
}

const show = (address: string, overrides: Partial<Navigation> = {}): void => {
  renderAt(
    <TooltipProvider>
      <SyncProvider staleAccountIds={[]}>
        <SidebarProvider><AppSidebar navigation={{ ...navigation, ...overrides }} /></SidebarProvider>
      </SyncProvider>
    </TooltipProvider>,
    address,
  )
}
const persona = (name: string): HTMLElement => screen.getByRole('link', { name: new RegExp(name) })
const current = (): (string | null)[] => screen.getAllByRole('link', { current: 'page' }).map((link) => link.getAttribute('href'))

describe('barra lateral', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.stubGlobal('fetch', async () => Response.json({ ok: true, value: { changes: [], blocked: null, error: null } }))
  })

  it('mostra os totais de alunos e aulas e abre o curso em outra aba mesmo sem personas', () => {
    show('/', { personas: [], pendingToday: 0 })
    const course = screen.getByRole<HTMLAnchorElement>('link', { name: /SaaS do Zero à Escala/ })
    const url = new URL(course.href)
    expect(course).toHaveTextContent(/\d+ alunos · \d+ aulas/)
    expect(url.origin + url.pathname).toBe('https://gabrielbuzzi.com/aplicativos')
    expect(url.searchParams.get('utm_content')).toBe('app')
    expect(course).toHaveAttribute('target', '_blank')
    expect(course).toHaveAttribute('rel', expect.stringContaining('noreferrer'))
  })

  it('leva às páginas do painel e marca a atual', () => {
    show('/agenda')
    const pages = ['Visão geral', 'Aquecimento', 'Agenda', 'Aparelhos'].map((name) => screen.getByRole('link', { name: new RegExp(`^${name}`) }).getAttribute('href'))
    expect(pages).toEqual(['/', '/aquecimento', '/agenda', '/aparelhos'])
    expect(current()).toEqual(['/agenda'])
  })

  it('resume a situação de cada persona', () => {
    show('/')
    expect(persona('Ana')).toHaveTextContent('Aquecendo, 4 de 7 dias')
    expect(persona('Ana')).toHaveTextContent('Já aqueceu hoje')
    expect(persona('Bia')).toHaveTextContent('Pausada')
    expect(persona('Duda')).toHaveTextContent('Sem conta ligada')
    expect(screen.getByText('faltam 2')).toBeVisible()
  })

  it('conta no singular e some quando não falta nenhuma', () => {
    show('/', { pendingToday: 1 })
    expect(screen.getByText('falta 1')).toBeVisible()
    cleanup()
    show('/', { pendingToday: 0 })
    expect(screen.queryByText(/falta/)).toBeNull()
  })

  it('leva à página da persona sem perder o período escolhido', () => {
    show('/personas/2?dias=90')
    expect(persona('Ana')).toHaveAttribute('href', '/personas/1?dias=90')
    expect(current()).toEqual(['/personas/2?dias=90'])
  })

  it('continua no aquecimento ao trocar de persona, se ela tem conta', () => {
    show('/aquecimento/12')
    expect(persona('Ana')).toHaveAttribute('href', '/aquecimento/11')
    expect(persona('Bia')).toHaveAttribute('href', '/aquecimento/21')
    expect(persona('Duda')).toHaveAttribute('href', '/personas/3')
    expect(current()).toEqual(['/aquecimento/11'])
  })
})
