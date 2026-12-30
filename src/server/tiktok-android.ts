// Reconhecimento da tela do TikTok no Android. Os nomes dos botões mudam em relação ao iPhone.
// A ponte abre este arquivo direto pelo Node: use só imports relativos.
import type { PhoneProgress } from '../lib/iphone.ts'
import { type AndroidElement, unnamed } from './android.ts'

interface ProfileCheck {
  onProfile: boolean
  issue?: Omit<NonNullable<PhoneProgress['issue']>, 'at'>
}

interface AndroidVideo {
  author: string
  like: AndroidElement
  liked: boolean
  comments: AndroidElement
}

const button = ({ role }: AndroidElement): boolean => role === 'button'
const only = <T>(items: T[]): T | undefined => items.length === 1 ? items[0] : undefined
const handleLabel = /^@[a-z0-9._]{2,24}$/i
const likeButton = /^curtir vídeo\b/i
const likedButton = /^(?:vídeo curtido|descurtir vídeo|remover curtida)\b/i

const commentField = (els: AndroidElement[]): AndroidElement | undefined => only(els.filter((e) => e.role === 'text_field' && !/pesquis|procurar/i.test(e.label)))

/** A folha de comentários continua mostrando partes do vídeo que está atrás. */
export const commentsOpen = (els: AndroidElement[]): boolean =>
  els.some((e) => /^(?:[\d.,]+(?: mil| mi)? comentários?|comentários)$/i.test(e.label)) ||
  els.some((e) => /^adicionar comentário/i.test(e.label))

export const isAccountPicker = (els: AndroidElement[]): boolean =>
  els.some((e) => e.label === 'Mudar de conta') && els.some((e) => button(e) && e.label === 'Adicionar conta')

/** No Android o autor só aparece na foto. Lives e anúncios sem esses controles ficam de fora. */
export const video = (els: AndroidElement[]): AndroidVideo | undefined => {
  if (commentsOpen(els) || isAccountPicker(els)) return
  const avatar = only(els.filter((e) => button(e) && /^perfil de \S/i.test(e.label)))
  const like = only(els.filter((e) => button(e) && (likeButton.test(e.label) || likedButton.test(e.label))))
  const comments = only(els.filter((e) => button(e) && /^leia ou adicione comentários/i.test(e.label)))
  if (!avatar || !like || !comments) return
  return { author: '@' + avatar.label.replace(/^perfil de /i, ''), like, liked: likedButton.test(like.label), comments }
}

/** Só o próprio perfil tem o menu e a aba de vídeos privados. */
const privateTab = (els: AndroidElement[]): AndroidElement | undefined =>
  isAccountPicker(els) || !els.some((e) => button(e) && e.label === 'Menu de perfil')
    ? undefined
    : els.find((e) => button(e) && e.label === 'Vídeos privados')

export const profile = (els: AndroidElement[], handle: string): ProfileCheck => {
  const expected = '@' + handle
  const tab = privateTab(els)
  if (!tab) return { onProfile: false, issue: {
    kind: 'profile_unconfirmed', message: `Abra o perfil de ${expected} no TikTok antes de iniciar.`,
  } }
  // Só o cabeçalho, acima das abas, prova a conta. A bio pode citar outras.
  const names = els.filter((e) => button(e) && e.frame.y < tab.frame.y && handleLabel.test(e.label)).map((e) => e.label.toLowerCase())
  const found = only([...new Set(names)])
  if (!found) return { onProfile: true, issue: {
    kind: 'profile_unconfirmed', message: `Não identifiquei um único @ no cabeçalho do perfil. Volte ao topo do perfil e confira ${expected}.`,
  } }
  if (found !== expected) return { onProfile: true, issue: {
    kind: 'profile_mismatch', message: `Encontrei ${found} no perfil do TikTok. A sessão é de ${expected}.`,
  } }
  return { onProfile: true }
}

const forbidden = /^(?:curtir|curtida$|vídeo curtido|descurtir|remover curtida|joinha|não gostei|seguir\b|deixar de seguir|adicion(?:e|ar) (?:ou remova|aos favoritos|comentário|conta)|compartilhar|repostar|republicar|enviar|publicar|postar|responder|criar\b|mensage(?:m|ns)|editar|excluir|sair da conta|menu de perfil|configurações|comprar|doar|permitir|aceitar|x?[\d.,]+(?: mil| mi)?$)/i
const profileTabs = /^(?:início|perfil|procurar|voltar|fechar|vídeos|vídeos curtidos)$/i

/** O nome, logo acima do @, abre a lista de contas. Tocar no próprio @ só copia o texto. */
const isProfileName = (els: AndroidElement[], e: AndroidElement): boolean => {
  const index = els.findIndex((other) => button(other) && handleLabel.test(other.label))
  return index > 0 && button(e) && e === els[index - 1]
}

/** Na lista de contas, só a conta da sessão pode ser escolhida, e só antes de o relógio começar. */
export const pickAccount = (els: AndroidElement[], target: string, handle: string, started: boolean): AndroidElement | undefined => {
  if (/^fechar$/i.test(target)) return only(els.filter((e) => button(e) && /^fechar$/i.test(e.label)))
  if (started || target.replace(/^@/, '').toLowerCase() !== handle) return
  return only(els.filter((e) => button(e) && e.label.toLowerCase() === handle))
}

export const canNavigate = (els: AndroidElement[], hits: AndroidElement[], started: boolean): boolean => {
  if (!hits.length || hits.some((e) => e.label === unnamed || forbidden.test(e.label))) return false
  if (!privateTab(els)) return true
  // No próprio perfil há atalhos para editar e publicar. Só as abas e, antes de começar, a troca de conta.
  return hits.some((e) => profileTabs.test(e.label) || (!started && isProfileName(els, e)))
}

const followButton = /^(?:seguir|seguindo|seguir de volta|mensagem)(?:$| )/i

/**
 * Telas com textos de outras pessoas, em que "fazer login" pode ser só uma legenda.
 * Um bloqueio de verdade abre outra tela, e o agente também relata o que vê nas capturas.
 */
export const showsContent = (els: AndroidElement[]): boolean =>
  commentsOpen(els) || !!video(els) || els.some((e) => button(e) &&
    (/^(?:procurar|pesquisar)$/i.test(e.label) || followButton.test(e.label) || (e.label === 'Início' && e.selected)))

/** O campo de busca abre em foco, com uma sugestão, ao lado de "Procurar". */
export const isSearch = (els: AndroidElement[]): boolean => {
  const field = only(els.filter((e) => e.role === 'text_field'))
  return !!field?.focused && !commentsOpen(els) && els.some((e) => button(e) && e.label === 'Procurar')
}

export const clearSearch = (els: AndroidElement[]): AndroidElement | undefined => only(els.filter((e) => button(e) && e.label === 'Limpar campo de pesquisa'))

export const emptyCommentField = (els: AndroidElement[]): AndroidElement | undefined => {
  const field = commentField(els)
  return field && /^adicionar comentário/i.test(field.value ?? '') ? field : undefined
}

/** O botão de enviar não tem nome: é o único sem nome na ponta direita, logo abaixo do texto digitado. */
export const publishButton = (els: AndroidElement[], message: string): AndroidElement | undefined => {
  const field = commentField(els)
  if (!field?.focused || field.value !== message) return
  const { x, y, w, h } = field.frame
  return only(els.filter((e) => button(e) && e.label === unnamed &&
    e.frame.x >= x + w * 0.75 && e.frame.y >= y + h && e.frame.y < y + h + 80))
}
