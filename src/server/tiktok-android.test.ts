import { describe, expect, it } from 'vitest'
import { type AndroidElement, unnamed } from '@/server/android'
import * as tiktok from '@/server/tiktok-android'

// Mesmos rótulos e posições de um Android 13 com o TikTok em português. As contas são inventadas.
const at = (label: string, frame: [number, number, number, number], values: Partial<AndroidElement> = {}): AndroidElement => {
  const [x, y, w, h] = frame
  return { role: 'button', label, value: null, frame: { x, y, w, h }, enabled: true, selected: false, focused: false, ...values }
}
const tabs = [at('Início', [0, 739, 75, 48]), at('Criar', [151, 739, 75, 48]), at('Perfil', [301, 739, 75, 48])]
const name = at('Bia em casa', [16, 87, 216, 41])
const profile = (handle = '@bia.casa'): AndroidElement[] => [
  at('Menu de perfil', [327, 30, 42, 40]), name, at(handle, [16, 131, 102, 15]),
  at('Reserva @lia.casa', [16, 225, 115, 49]), at('Vídeos', [16, 284, 86, 40]), at('Vídeos privados', [102, 284, 86, 40]),
  at('Vídeos curtidos', [274, 284, 86, 40]), ...tabs,
]
const like = at('Curtir vídeo. 1.081 curtidas', [313, 438, 64, 60])
const comments = at('Leia ou adicione comentários. 66 comentários', [313, 498, 64, 60])
const video = [at('Perfil de nina', [324, 376, 44, 44]), at('Seguir nina', [316, 404, 61, 34]), like, comments, at('Vídeo', [0, 0, 376, 739]), ...tabs]
const picker = [
  at('Mudar de conta', [123, 303, 130, 22], { role: 'text' }), at('Fechar', [328, 292, 40, 44]),
  at('bia.casa', [0, 348, 376, 72]), at('lia.casa', [0, 420, 376, 72]), at('Adicionar conta', [0, 708, 376, 55]),
]
const field = (value: string, focused = true): AndroidElement => at(value, [72, 418, 278, 54], { role: 'text_field', value, focused })

describe('perfil', () => {
  it('aceita só o @ do cabeçalho do próprio perfil', () => {
    expect(tiktok.profile(profile(), 'bia.casa')).toEqual({ onProfile: true })
    expect(tiktok.profile(profile('@lia.casa'), 'bia.casa').issue).toMatchObject({ kind: 'profile_mismatch' })
    expect(tiktok.profile(video, 'bia.casa')).toMatchObject({ onProfile: false, issue: { kind: 'profile_unconfirmed' } })
  })
  it('pede para voltar ao topo quando o cabeçalho não aparece', () => {
    const scrolled = profile().filter(({ label }) => label !== '@bia.casa')
    expect(tiktok.profile(scrolled, 'bia.casa')).toMatchObject({ onProfile: true, issue: { kind: 'profile_unconfirmed' } })
  })
  it('abre a lista de contas só antes de começar e nunca o menu', () => {
    expect(tiktok.canNavigate(profile(), [name], false)).toBe(true)
    expect(tiktok.canNavigate(profile(), [name], true)).toBe(false)
    expect(tiktok.canNavigate(profile(), [at('Menu de perfil', [327, 30, 42, 40])], false)).toBe(false)
  })
})

describe('lista de contas', () => {
  it('escolhe só a conta da sessão, e só antes de começar', () => {
    expect(tiktok.isAccountPicker(picker)).toBe(true)
    expect(tiktok.pickAccount(picker, '@bia.casa', 'bia.casa', false)?.label).toBe('bia.casa')
    expect(tiktok.pickAccount(picker, '@bia.casa', 'bia.casa', true)).toBeUndefined()
    expect(tiktok.pickAccount(picker, 'lia.casa', 'bia.casa', false)).toBeUndefined()
    expect(tiktok.pickAccount(picker, 'Adicionar conta', 'bia.casa', false)).toBeUndefined()
    expect(tiktok.pickAccount(picker, 'Fechar', 'bia.casa', true)?.label).toBe('Fechar')
  })
})

describe('vídeo', () => {
  it('identifica o autor e a curtida, e ignora lives', () => {
    expect(tiktok.video(video)).toMatchObject({ author: '@nina', liked: false })
    expect(tiktok.video(video.with(2, at('Vídeo curtido. 1.082 curtidas', [313, 438, 64, 60])))).toMatchObject({ liked: true })
    expect(tiktok.video([at('LIVE', [0, 0, 376, 739]), ...tabs])).toBeUndefined()
  })
  it.each([like.label, 'Seguir nina', 'Compartilhar vídeo. 60 compartilhamentos', 'Criar', 'Mensagens', unnamed])('não toca em %s', (label) => {
    // Um toque por coordenadas acerta também o vídeo que está atrás do botão.
    expect(tiktok.canNavigate(video, [at(label, [0, 0, 9, 9]), at('Vídeo', [0, 0, 376, 739])], true)).toBe(false)
  })
  it('abre os comentários e não confunde a folha com o vídeo', () => {
    expect(tiktok.canNavigate(video, [comments], true)).toBe(true)
    const sheet = [...video, at('66 comentários', [112, 305, 115, 41], { role: 'text' })]
    expect(tiktok.commentsOpen(sheet)).toBe(true)
    expect(tiktok.video(sheet)).toBeUndefined()
  })
})

describe('avisos do app', () => {
  const caption = at('Como fazer login em duas contas', [16, 400, 160, 32])
  it('não procura avisos onde há legendas de outras pessoas', () => {
    expect(tiktok.showsContent([at('Procurar', [300, 33, 56, 32]), caption])).toBe(true)
    expect(tiktok.showsContent([at('Início', [0, 739, 75, 48], { selected: true }), at('LIVE', [0, 0, 376, 739]), caption])).toBe(true)
    expect(tiktok.showsContent([at('Seguir', [16, 200, 160, 32]), caption])).toBe(true)
  })
  it('continua atento na tela de login e no próprio perfil', () => {
    expect(tiktok.showsContent([at('Fazer login', [16, 400, 340, 44]), ...tabs])).toBe(false)
    expect(tiktok.showsContent(profile())).toBe(false)
  })
})

describe('digitação', () => {
  it('reconhece o campo de busca só em foco e fora dos comentários', () => {
    const search = at('Procurar', [300, 33, 56, 32])
    expect(tiktok.isSearch([field('decoração'), search])).toBe(true)
    expect(tiktok.isSearch([field('decoração', false), search])).toBe(false)
    expect(tiktok.isSearch([field('Adicionar comentário...'), search])).toBe(false)
  })
  it('só publica o texto aprovado e pelo botão certo', () => {
    const photo = at(unnamed, [6, 493, 44, 36])
    const publish = at(unnamed, [313, 493, 52, 32])
    expect(tiktok.publishButton([field('Que ideia boa!'), photo, publish], 'Que ideia boa!')).toBe(publish)
    expect(tiktok.publishButton([field('Que ideia'), photo, publish], 'Que ideia boa!')).toBeUndefined()
    expect(tiktok.publishButton([field('Que ideia boa!'), photo], 'Que ideia boa!')).toBeUndefined()
    expect(tiktok.emptyCommentField([field('Adicionar comentário...')])).toBeDefined()
    expect(tiktok.emptyCommentField([field('rascunho')])).toBeUndefined()
  })
})
