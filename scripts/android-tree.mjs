// Traduz a árvore do Android para o vocabulário que a ponte já usa no iPhone: papel, rótulo, valor e pontos.
// Os apps mudam os ids internos a cada versão. Só use aqui os ids legíveis, que se mantêm.
const clean = (value) => value?.replace(/[\u200e\u200f\u2066-\u2069]/g, '').trim() ?? ''
const idOf = (node) => node.identifier?.split(':id/').at(-1) ?? ''
const handleText = /^@[\w.]+$/
const isField = (node) => node.editable || /EditText$/.test(node.type ?? '')

const labelOf = (node) => {
  if (isField(node)) return clean(node.contentDescription || node.placeholder || node.hint)
  const raw = clean(node.text || node.label)
  // No próprio perfil, o TikTok pode colar o lápis de edição no @. O ícone vem como um caractere invisível.
  const name = raw.replace(/\s*\uFFFC$/, '')
  const text = handleText.test(name) ? name : raw
  // O leitor de tela fala a descrição antes do texto. O @ é a exceção: ele identifica a conta.
  return handleText.test(text) ? text : clean(node.contentDescription) || text
}

const roleOf = (node) => {
  if (isField(node)) return 'text_field'
  if (node.kind === 'button' || /Button$/.test(node.type ?? '') || (node.clickable && labelOf(node))) return 'button'
  if (labelOf(node) && !/Image/.test(node.type ?? '')) return 'text'
  return /Image/.test(node.type ?? '') ? 'image' : 'other'
}

const rowHandle = /^@?((?=.*[a-z])[a-z0-9._]{1,30})(?:$|,)/
const only = (items) => items.length === 1 ? items[0] : undefined

const instagramTabs = { feed_tab: 'Início', search_tab: 'Explorar', clips_tab: 'Reels', profile_tab: 'Perfil', direct_tab: 'Direct' }
const instagramTitle = /^action_bar_(?:title|large_title_auto_size)$/

/** Nomes que o Instagram dá aos controles no Android, iguais em qualquer idioma. */
const instagramRule = (node) => {
  const id = idOf(node)
  if (instagramTabs[id]) return { role: 'tab', label: instagramTabs[id], whole: true }
  if (id === 'like_button') {
    const liked = node.selected || /^(?:descurtir|não curtir|remover curtida|curtido|curtiu|unlike|liked)/i.test(labelOf(node))
    return { role: 'button', label: liked ? 'Descurtir' : 'Curtir', whole: true }
  }
  if (id === 'comment_button') return { role: 'button', label: 'Comentar', whole: true }
  if (/^(?:like|comment|share|repost|save)_count$/.test(id)) return { role: 'text' }
  if (id === 'clips_author_username') return { role: 'button', label: clean(node.text || node.label) }
  if (instagramTitle.test(id)) return { label: clean(node.text || node.label) }
  if (id === 'action_bar_search_edit_text') return { role: 'search_field', label: 'Pesquisar' }
  if (/^layout_comment_thread_post_button/.test(id)) return { role: 'button', label: 'Publicar', whole: true }
}

const tiktokRule = (node) => {
  const label = labelOf(node)
  if (/^like video\b/i.test(label) || /^curtir vídeo\b/i.test(label))
    return { role: 'button', label: node.selected ? 'Vídeo curtido' : label.replace(/^like video/i, 'Curtir vídeo'), whole: true }
  if (/^read or add comments/i.test(label)) return { label: label.replace(/^read or add comments/i, 'Leia ou adicione comentários') }
}

const rules = { tiktok: tiktokRule, instagram: instagramRule }

const instagramScreen = (elements) => {
  if (!elements.some((e) => /^(?:adicionar conta(?: do instagram)?|add (?:instagram )?account)$/i.test(e.label))) return elements
  // Na lista de contas, cada linha vira o mesmo rótulo do iPhone. A ponte só aceita a linha da conta certa.
  return elements.map((e) => {
    if (!e.clickable || instagramTitle.test(e.id)) return e
    const name = [e.label, ...e.inside].map((text) => rowHandle.exec(text)?.[1]).find(Boolean)
    return name ? { ...e, role: 'button', label: `Perfil do Instagram, ${name}` } : e
  })
}

const tiktokScreen = (elements) => {
  const authors = elements.filter((e) => e.id === 'title' && e.label)
  const video = elements.some((e) => /^(?:curtir vídeo|vídeo curtido)/i.test(e.label))
  // Com os comentários abertos, cada pessoa também usa "title". Sem um autor único, não adivinhe.
  const author = video ? only(authors) : undefined
  const isComment = (e) => /coment|comment/i.test(e.label)
  const searching = elements.some((e) => e.role !== 'text_field' && /^(?:pesquisar|pesquisa|buscar|search)$/i.test(e.label))
  const fields = elements.filter((e) => e.role === 'text_field')
  const draft = fields.some((e) => e.value && !searching)
  // O botão de publicar vem sem nome. O TikTok deixa no lugar o número interno do texto.
  const unnamed = (e) => /^@\d{6,}$/.test(e.label)
  const publish = draft ? only(elements.filter((e) => e.role === 'button' && unnamed(e))) : undefined
  return elements.map((e) => {
    if (e === author) return { ...e, role: 'button', label: '@' + e.label.replace(/^@/, '') }
    if (e === publish) return { ...e, label: 'Publicar comentário' }
    if (unnamed(e)) return { ...e, label: '' }
    if (e.role === 'text_field' && !isComment(e) && (searching || /pesquis|busc|search/i.test(e.label))) return { ...e, role: 'search_field' }
    return e
  })
}

const screens = { tiktok: tiktokScreen, instagram: instagramScreen }

/**
 * `scale` é quantos pixels cabem em um ponto. Os toques voltam para pixels no adaptador.
 * Um item clicável sem nome assume o do único texto que tem dentro, como faz o leitor de tela.
 */
export const readTree = (nodes, { bundle, platform, scale, viewport }) => {
  const own = nodes.filter((n) => n.bundleId === bundle && n.visibleToUser !== false && n.rect?.width > 0 && n.rect.height > 0)
  const byIndex = new Map(nodes.map((n) => [n.index, n]))
  const ancestors = (node) => {
    const list = []
    for (let at = byIndex.get(node.parentIndex); at; at = byIndex.get(at.parentIndex)) list.push(at)
    return list
  }
  const inside = new Map(own.map((n) => [n.index, []]))
  for (const node of own) for (const parent of ancestors(node)) inside.get(parent.index)?.push(node)

  const hidden = new Set()
  const point = (value) => Math.round(value / scale)
  const elements = own.map((node) => {
    const rule = rules[platform]?.(node)
    const children = inside.get(node.index).filter((n) => labelOf(n))
    let label = rule?.label ?? labelOf(node)
    let role = rule?.role ?? roleOf(node)
    let selected = !!node.selected
    let inner = []
    if (rule?.whole) inner = inside.get(node.index)
    else if (label && node.clickable) inner = children.filter((n) => !n.clickable && !isField(n) && label.includes(labelOf(n)))
    else if (!label && node.clickable) {
      const child = only(children)
      if (child && !child.clickable && !isField(child) && !rules[platform]?.(child)) {
        label = labelOf(child)
        role = 'button'
        selected ||= !!child.selected
        inner = [child]
      }
    }
    for (const n of inner) hidden.add(n.index)
    const field = isField(node)
    return {
      index: node.index,
      id: idOf(node),
      clickable: !!node.clickable,
      inside: children.map(labelOf),
      role, label,
      ...(field ? { value: node.hintShowing ? '' : clean(node.value ?? node.text), focused: !!node.focused } : {}),
      ...(selected ? { selected } : {}),
      enabled: node.enabled !== false,
      frame: { x: point(node.rect.x), y: point(node.rect.y), w: point(node.rect.width), h: point(node.rect.height) },
    }
  }).filter((e) => !hidden.has(e.index))

  const known = (screens[platform] ?? ((list) => list))(elements)
    .filter((e) => e.label || e.clickable || e.value !== undefined)
    .map(({ index, id, clickable, inside: texts, ...e }) => e)
  const app = { role: 'application', label: '', enabled: true, frame: { x: 0, y: 0, w: point(viewport.width), h: point(viewport.height) } }
  return [app, ...known]
}

/** Aceita os seletores que a ponte manda ao `iph`: `role=… label="…"`, `label~="…"`, um rótulo literal ou `x,y`. */
export const findTarget = (elements, target) => {
  const point = /^(\d+),(\d+)$/.exec(target)
  if (point) return { x: Number(point[1]), y: Number(point[2]) }
  const selector = /^role=(\w+)(?: label(~?)="(.*)")?$/.exec(target)
  const hits = elements.filter((e) => e.enabled && e.role !== 'application' && (selector
    ? e.role === selector[1] && (selector[3] === undefined || (selector[2] ? e.label.includes(selector[3]) : e.label === selector[3]))
    : e.label === target))
  const hit = only(hits)
  if (!hit) throw Error(hits.length ? `Há ${hits.length} controles iguais a ${target}.` : `Não encontrei ${target} na tela.`)
  return { x: Math.round(hit.frame.x + hit.frame.w / 2), y: Math.round(hit.frame.y + hit.frame.h / 2) }
}
