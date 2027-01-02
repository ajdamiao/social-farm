import { describe, expect, it } from 'vitest'
// @ts-expect-error O adaptador é JavaScript puro, aberto direto pelo Node.
import { findTarget, readTree } from '../../scripts/android-tree.mjs'
// @ts-expect-error Idem.
import * as ig from '../../scripts/instagram.mjs'
// @ts-expect-error Idem.
import { profile } from '../../scripts/tiktok.mjs'

interface Element {
  role: string
  label: string
  value?: string
  selected?: boolean
  frame: { x: number; y: number; w: number; h: number }
}

// Rótulos e ids iguais aos que os apps usam no Android. Contas e textos são inventados.
type Node = Record<string, unknown>
const nodesOf = (bundleId: string, list: Node[]): Node[] => list.map((node, index) => ({
  index, bundleId, enabled: true, visibleToUser: true, type: 'android.widget.FrameLayout',
  rect: { x: 0, y: index * 100, width: 1080, height: 100 }, ...node,
}))
const read = (platform: 'tiktok' | 'instagram', list: Node[]): Element[] => {
  const bundle = platform === 'tiktok' ? 'com.zhiliaoapp.musically' : 'com.instagram.android'
  return readTree(nodesOf(bundle, list), { bundle, platform, scale: 2.625, viewport: { width: 1080, height: 2400 } })
}
const button = (label: string, extra: Node = {}): Node => ({ type: 'android.widget.Button', label, clickable: true, ...extra })
const text = (label: string, extra: Node = {}): Node => ({ type: 'android.widget.TextView', label, ...extra })
const field = (placeholder: string, value = '', extra: Node = {}): Node =>
  ({ type: 'android.widget.EditText', editable: true, placeholder, value: value || placeholder, hintShowing: !value, clickable: true, ...extra })
const labels = (elements: Element[]): string[] => elements.map(({ label }) => label).filter(Boolean)
const tt = (id: string): Node => ({ identifier: `com.zhiliaoapp.musically:id/${id}` })
const insta = (id: string): Node => ({ identifier: `com.instagram.android:id/${id}` })

describe('leitura do Android', () => {
  it('converte pixels em pontos e ignora outros apps, itens ocultos e textos repetidos dentro do botão', () => {
    const elements = read('tiktok', [
      { clickable: true, rect: { x: 0, y: 2100, width: 270, height: 210 } },
      text('Perfil', { parentIndex: 0 }),
      button('Curtir vídeo. 22 curtidas'),
      text('22', { parentIndex: 2 }),
      text('Relógio', { bundleId: 'com.android.systemui' }),
      text('Oculto', { visibleToUser: false }),
    ])
    expect(labels(elements)).toEqual(['Perfil', 'Curtir vídeo. 22 curtidas'])
    expect(elements[1]).toMatchObject({ role: 'button', label: 'Perfil', frame: { x: 0, y: 800, w: 103, h: 80 } })
  })

  it('só toca em um controle único e ativo', () => {
    const elements = read('tiktok', [button('Seguir'), button('Seguir'), button('Perfil'), button('Loja', { enabled: false })])
    expect(findTarget(elements, 'role=button label="Perfil"')).toEqual({ x: 206, y: 95 })
    expect(findTarget(elements, '12,34')).toEqual({ x: 12, y: 34 })
    expect(() => findTarget(elements, 'Seguir')).toThrow('2 controles')
    expect(() => findTarget(elements, 'Loja')).toThrow('Não encontrei')
  })
})

describe('TikTok no Android', () => {
  const own = [text('Nina'), button('@nina.testa'), text('12'), text('Seguindo'), button('Editar'), text('bio com @outra')]

  it('confirma só o próprio perfil, pelo @ acima dos contadores', () => {
    expect(profile(read('tiktok', own), 'nina.testa', true)).toEqual({ onProfile: true })
    expect(profile(read('tiktok', own), 'bia', true).issue.kind).toBe('profile_mismatch')
    const other = own.filter(({ label }) => label !== 'Editar')
    expect(profile(read('tiktok', other), 'nina.testa', true).issue.kind).toBe('profile_unconfirmed')
  })

  it('confirma o próprio perfil na versão sem o botão Editar, com o lápis colado no @', () => {
    const screen = (...extra: Node[]): Element[] => read('tiktok', [
      button('Visualizações do perfil'), button('Nina1'), button('@nina.testa\uFFFC'), text('0'), text('Seguindo'), text('0'), text('Seguidor'), ...extra,
    ])
    const own = screen(button('Menu de perfil'), button('Vídeos privados'))
    expect(labels(own)).toContain('@nina.testa')
    expect(profile(own, 'nina.testa', true)).toEqual({ onProfile: true })
    expect(profile(own, 'bia', true).issue.kind).toBe('profile_mismatch')
    for (const extra of [[], [button('Menu de perfil')], [button('Vídeos privados')]])
      expect(profile(screen(...extra), 'nina.testa', true).issue.kind).toBe('profile_unconfirmed')
  })

  it('dá @ ao autor do vídeo, mas não adivinha com os comentários abertos', () => {
    const video = [button('Lia Estuda', tt('title')), button('Curtir vídeo. 1,2 mil curtidas')]
    expect(labels(read('tiktok', video))).toContain('@Lia Estuda')
    expect(labels(read('tiktok', [...video, button('Bia', tt('title'))])).filter((label) => label.startsWith('@'))).toEqual([])
  })

  it('mostra como curtido o vídeo cujo coração está marcado', () => {
    expect(labels(read('tiktok', [button('Curtir vídeo', { selected: true })]))).toEqual(['Vídeo curtido'])
  })

  it('separa busca de comentário e só nomeia o botão de publicar com texto escrito', () => {
    expect(read('tiktok', [field('Pesquisar'), button('Pesquisar')])[1]).toMatchObject({ role: 'search_field', value: '' })
    const empty = read('tiktok', [field('Adicionar comentário…'), button('@2131823344')])
    expect(empty[1]).toMatchObject({ role: 'text_field', value: '' })
    expect(labels(empty)).not.toContain('Publicar comentário')
    expect(labels(read('tiktok', [field('Adicionar comentário…', 'Adorei a dica'), button('@2131823344')]))).toContain('Publicar comentário')
  })
})

describe('Instagram no Android', () => {
  const tabs = [
    { ...insta('clips_tab'), label: 'Reels', clickable: true, rect: { x: 216, y: 2200, width: 216, height: 130 } },
    { ...insta('search_tab'), label: 'Pesquisar e explorar', clickable: true, rect: { x: 432, y: 2200, width: 216, height: 130 } },
    { ...insta('profile_tab'), label: 'Perfil', clickable: true, rect: { x: 864, y: 2200, width: 216, height: 130 } },
  ]

  it('confirma o perfil pelo título e abre a aba Reels de baixo, não a do perfil', () => {
    const elements = read('instagram', [
      text('nina.testa', insta('action_bar_title')), button('Editar perfil'),
      { ...insta('profile_tab_icon_view'), label: 'Reels', clickable: true, rect: { x: 0, y: 1300, width: 300, height: 120 } }, ...tabs,
    ])
    expect(ig.matchesProfile(elements, 'nina.testa')).toBe(true)
    expect(ig.matchesProfile(elements, 'bia')).toBe(false)
    expect(ig.reelsTabPoint(elements)).toBe('123,863')
    expect(ig.canNavigate(elements, elements.filter(({ label }) => label === 'Explorar'), 'nina.testa', true)).toBe(true)
  })

  it('reconhece autor e curtida do Reel', () => {
    const reel = (liked: boolean): Element[] => read('instagram', [
      text('Reel de lia.estuda. Toque duas vezes para pausar'), button('lia.estuda', insta('clips_author_username')),
      { ...insta('like_button'), type: 'android.widget.ImageView', label: 'Curtir', clickable: true, selected: liked },
      button('Curtidas: 30', insta('like_count')), button('Comentar', insta('comment_button')), button('Comentários: 8', insta('comment_count')),
    ])
    expect(ig.reel(reel(false))).toMatchObject({ author: '@lia.estuda', liked: false })
    expect(ig.reel(reel(true))).toMatchObject({ author: '@lia.estuda', liked: true })
  })

  it('na lista de contas, só libera a linha da conta certa', () => {
    const elements = read('instagram', [
      { clickable: true }, text('nina.testa', { parentIndex: 0 }), text('3 notificações', { parentIndex: 0 }),
      { clickable: true }, text('bia', { parentIndex: 3 }),
      button('Adicionar conta do Instagram'),
    ])
    const hits = (name: string): Element[] => elements.filter((element) => ig.matchesAccountTarget(element, name))
    expect(ig.isAccountPicker(elements)).toBe(true)
    expect(ig.canNavigate(elements, hits('@nina.testa'), 'nina.testa', false)).toBe(true)
    expect(ig.canNavigate(elements, hits('@bia'), 'nina.testa', false)).toBe(false)
  })

  it('reconhece o campo de comentário vazio, o rascunho e o botão de publicar', () => {
    const post = button('Publicar', insta('layout_comment_thread_post_button_click_area'))
    const thread = insta('layout_comment_thread_edittext')
    expect(ig.commentField(read('instagram', [field('Adicione um comentário…', '', thread), post]), 'nina')).toMatchObject({ value: '' })
    const draft = read('instagram', [field('Adicione um comentário…', 'Boa dica', thread), post])
    expect(ig.commentField(draft, 'nina')).toMatchObject({ value: 'Boa dica' })
    expect(ig.publishButton(draft)).toMatchObject({ label: 'Publicar' })
  })
})
