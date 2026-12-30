// Ponte MCP privada de uma única execução. O Codex não recebe um terminal.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, renameSync, existsSync, statSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { platforms } from '../src/lib/platform.ts'
import { dismissalOptions, isAlert, isContent, isDismissal, requiresConsent, screenKey } from './iphone-navigation.mjs'
import * as ig from './instagram.mjs'
import * as tiktok from './tiktok.mjs'
import { createAndroid, toTypeable } from '../src/server/android.ts'
import { retryBusy } from '../src/server/host.ts'
import * as tiktokAndroid from '../src/server/tiktok-android.ts'

// Com o número de série de um Android, a ponte usa o adb no lugar do iph.
const [directory, handle, duration, platform = 'tiktok', serial = ''] = process.argv.slice(2)
if (!Object.hasOwn(platforms, platform)) throw Error('Rede desconhecida.')
const { bundle, name: app } = platforms[platform]
const instagram = platform === 'instagram'
if (serial && instagram) throw Error('As sessões do Instagram ainda não funcionam no Android.')
const android = serial ? createAndroid(serial, platform) : null
process.chdir(directory)
// A fila usa este número para encerrar a ponte se o Codex cair.
writeFileSync('ponte.pid', String(process.pid))
const progress = { started: 0, platform, handle, likes: [], comments: [], searches: [], videos: [], events: [], warning: '' }
// Ao retomar, a fila deixa aqui o que já foi feito.
if (existsSync('progress.json')) {
  const previous = JSON.parse(readFileSync('progress.json', 'utf8'))
  if ((previous.platform ?? 'tiktok') !== platform || previous.handle !== handle)
    throw Error('O progresso salvo pertence a outra conta.')
  Object.assign(progress, previous)
}
const save = (message) => {
  if (message) progress.events.push({ at: Date.now(), message })
  writeFileSync('progress.tmp', JSON.stringify(progress))
  retryBusy(() => renameSync('progress.tmp', 'progress.json'))
}
const check = () => {
  if (existsSync('lease') && Date.now() - statSync('lease').mtimeMs > 60000) throw Error('A fila foi encerrada.')
  if (existsSync('stop') || progress.warning) throw Error(progress.warning || 'Execução interrompida.')
}
const fail = (issue) => {
  // A fila registra a tentativa com esse motivo. Cada chamada já fica no log do Codex.
  progress.issue = { ...issue, at: Date.now() }
  save()
  throw Error(issue.message)
}
const readTimeout = () => fail({
  kind: 'read_failed', message: `A tela não respondeu. Use abrir(false) uma vez e leia de novo o ${app} antes de tocar.`,
})
const runIph = (...args) => {
  check()
  if (android) {
    const answer = android(...args)
    if (args[0] === 'read' && answer.error?.code === 'ax_timeout') readTimeout()
    return answer
  }
  let result
  try {
    // O iph pode levar 30 s para confirmar o gesto de fechar uma janela do Instagram.
    const timeout = args[0] === 'swipe' ? 40_000 : 30_000
    result = JSON.parse(execFileSync('iph', args, { encoding: 'utf8', timeout, maxBuffer: 4e6 }))
  } catch (error) {
    if (args[0] === 'read' && error.code === 'ETIMEDOUT') readTimeout()
    if (!error.stdout) throw Error('Falha ao chamar o iph. Confira o cabo e o desbloqueio.')
    result = JSON.parse(error.stdout)
    if (error.status === 3 && args[0] === 'read') result.outcome = 'pending'
  }
  return result
}
const checked = (result) => {
  if (!result.ok) throw Error(result.error?.message || 'Resultado incerto. Leia a tela antes de continuar.')
  return result
}
const iph = (...args) => checked(runIph(...args))
// Uma leitura pendente não informa qual app está em foco. Aguarde a mesma solicitação
// e, se ela travar, peça uma nova árvore uma única vez. Nunca repita o toque anterior.
const readScreen = () => {
  let state = runIph('read')
  if (state.outcome === 'pending' && state.request_id != null)
    state = runIph('read', '--request-id', String(state.request_id))
  if (state.outcome === 'pending') state = runIph('read', '--reask')
  if (state.outcome === 'pending' || state.error?.code === 'ax_timeout') readTimeout()
  return checked(state)
}
const profile = (els) => {
  if (android) return tiktokAndroid.profile(els, handle)
  if (!instagram) return tiktok.profile(els, handle)
  const onProfile = ig.onProfile(els)
  if (ig.matchesProfile(els, handle)) return { onProfile }
  const issue = onProfile
    ? { kind: 'profile_mismatch', message: `O cabeçalho do Instagram não corresponde a @${handle}.` }
    : { kind: 'profile_unconfirmed', message: `Abra o perfil de @${handle} no Instagram antes de iniciar.` }
  return { onProfile, issue }
}
/** O TikTok do iPhone não informa se o vídeo foi curtido. Nos outros casos, dá para conferir na própria tela. */
const verifiable = instagram || !!android
const currentVideo = (els) => android ? tiktokAndroid.video(els) : instagram ? ig.reel(els) : undefined
const screen = (dismissIntro = false, recheck = false) => {
  const state = readScreen()
  if (progress.issue?.kind === 'read_failed') {
    delete progress.issue
    save()
  }
  const front = state.apps?.[0]
  if (front?.bundle_id ? front.bundle_id !== bundle : front?.name !== app)
    throw Error(`${app} fora de foco. Abra o ${app}.`)
  const els = state.elements || []
  const alert = !(android && tiktokAndroid.showsContent(els)) && els.find((e) => ((instagram && ig.isWarning(e)) || isAlert(e)) && !isContent(e, handle))
  if (alert) {
    progress.warning = alert.label.slice(0, 300)
    save(`Aviso do ${app}. Fila interrompida.`)
    throw Error(progress.warning)
  }
  const intro = instagram && ig.metaIntro(els)
  if (intro) {
    if (!dismissIntro || !intro.gesture) throw Error('A apresentação da Meta AI continua aberta. Use ler. Não aceite os termos.')
    watched = ''
    iph('swipe', intro.gesture, '--duration', '220')
    const after = screen()
    save('Apresentação da Meta AI fechada sem aceitar os termos.')
    return after
  }
  if (progress.started) {
    const { onProfile, issue } = profile(els)
    if (onProfile && issue?.kind === 'profile_mismatch') {
      // O cabeçalho pode estar carregando. Só uma segunda leitura igual encerra a sessão.
      if (!recheck) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800)
        return screen(dismissIntro, true)
      }
      writeFileSync('stop', '')
      fail(issue)
    }
  }
  return els
}
let watched = ''
const tools = []
const actions = {}
const string = { type: 'string', minLength: 1, maxLength: 300 }
const register = (name, description, properties, action) => {
  tools.push({
    name,
    description,
    inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
  })
  actions[name] = action
}
const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const clock = () => ({
  conta: handle,
  rede: app,
  segundosRestantes: progress.started
    ? Math.max(0, Math.ceil(Number(duration) * 60 - (Date.now() - progress.started) / 1000))
    : null,
})
register('tempo', 'Tempo real restante na sessão.', {}, clock)
register(
  'abrir',
  instagram ? 'Abre apenas o Instagram. Use reiniciar=false.' : 'Abre somente o TikTok. Use reiniciar apenas para conferir curtidas.',
  { reiniciar: { type: 'boolean' } },
  async ({ reiniciar }) => {
    watched = ''
    const opened = runIph('launch', bundle, ...(reiniciar ? ['--restart'] : []))
    // Às vezes o iOS fecha o app e recusa a reabertura imediata. Abrir de novo é seguro.
    if (reiniciar && !opened.ok) {
      await wait(1500)
      iph('launch', bundle)
    } else checked(opened)
    save(reiniciar ? 'Conferindo curtidas' : 'Abrindo ' + app)
    return clock()
  },
)
const tried = new Map()
const exits = (els) => {
  if (instagram ? ig.isAccountPicker(els) : els.some((e) => e.label === 'Adicionar conta')) return []
  return dismissalOptions(els, tried)
}
const describe = (els) => ({
  saidas: exits(els).map((e) => e.label),
  tela: els.slice(0, 80).map((e) => {
    const value = e.value?.toString().slice(0, 100) ?? (instagram && e.selected ? 'selecionado' : null)
    return [e.role, e.label?.slice(0, 400), value, e.frame]
  }),
  ...clock(),
})
register('ler', `Lê a tela do ${app} em pontos. "saidas" lista botões de dispensa disponíveis para tocar pelo nome.`, {}, () =>
  describe(screen(true)))
register('ver', `Captura visual do ${app}. Coordenadas de toque em pontos, não pixels.`, {}, async () => {
  screen(true)
  iph('screenshot', '-o', 'screen.png')
  if (android) {
    // Há Androids com telas de 1440 pixels de largura, grandes demais para enviar a cada captura.
    const { default: sharp } = await import('sharp')
    const image = await sharp(readFileSync('screen.png')).resize({ width: 720, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
    return { content: [{ type: 'image', mimeType: 'image/jpeg', data: image.toString('base64') }] }
  }
  return { content: [{ type: 'image', mimeType: 'image/png', data: readFileSync('screen.png', 'base64') }] }
})
if (android) register('voltar', 'Aperta o botão Voltar do Android. Fecha o teclado, os comentários ou a tela atual.', {}, () => {
  watched = ''
  iph('back')
  return clock()
})
register('iniciar', 'Confere o @ no perfil e inicia o relógio uma única vez.', {}, () => {
  const { issue } = profile(screen())
  if (issue) fail(issue)
  if (!progress.started) {
    delete progress.issue
    const elapsed = progress.elapsed
    delete progress.elapsed
    progress.started = Date.now() - (elapsed ?? 0) * 1000
    save(elapsed === undefined ? 'Perfil confirmado. Sessão iniciada.' : 'Perfil confirmado. Sessão retomada.')
  } else if (progress.issue) {
    delete progress.issue
    save()
  }
  return clock()
})
if (verifiable) register('conferir', 'Após o tempo zerar, confirma novamente o perfil e informa as curtidas verificadas.', {}, () => {
  if (clock().segundosRestantes !== 0 || profile(screen()).issue) throw Error('Volte ao perfil correto ao final da sessão.')
  progress.verifiedAt = Date.now()
  save('Perfil e curtidas conferidos.')
  return { ...clock(), confirmedLikes: progress.likes.length }
})
const tapControl = ({ role, label }) => {
  if (!label || /["\\\n\r]/.test(label)) throw Error('Controle não identificado.')
  iph('tap', `role=${role} label="${label}"`, '--no-wait')
}
const dismiss = async (els, hits) => {
  const controls = hits.filter((e) => ['button', 'link', 'tab'].includes(e.role))
  const button = controls.length === 1 && controls[0]
  if (!button || !exits(els).includes(button))
    throw Error('Saída ambígua, indisponível ou já tentada. Use ler e ver para escolher outro caminho.')
  const before = screenKey(els)
  tried.set(button.label, before)
  watched = ''
  save(`Tentando dispensar a tela com “${button.label}”.`)
  tapControl(button)
  await wait(450)
  const after = screen()
  if (screenKey(after) === before) {
    save(`A tela não mudou após “${button.label}”.`)
    throw Error('A tela não mudou. Não repita o toque por coordenadas. Use ler e ver para escolher outro caminho.')
  }
  save(`A tela mudou após “${button.label}”.`)
  return describe(after)
}
register(
  'tocar',
  'Toca em um rótulo literal ou ponto x,y para navegação. Para dispensar uma tela opcional, escolha um rótulo de saidas. Não use para curtir nem enviar.' +
    (instagram ? ' No seletor de contas, use somente @' + handle + ' ou Fechar.' : ''),
  { alvo: string },
  ({ alvo }) => {
    const els = screen()
    const point = /^(\d+),(\d+)$/.exec(alvo)
    if (instagram && /^(?:fechar(?: comentários)?|voltar|close(?: comments)?|back)$/i.test(alvo)) {
      const gesture = ig.dismissComments(els)
      if (gesture) {
        watched = ''
        iph('swipe', gesture, '--duration', '220')
        return clock()
      }
    }
    const hits = els.filter((e) => {
      const f = e.frame
      return point
        ? f && +point[1] >= f.x && +point[1] <= f.x + f.w && +point[2] >= f.y && +point[2] <= f.y + f.h
        : e.label === alvo || (instagram && ig.matchesAccountTarget(e, alvo))
    })
    if (progress.started && hits.some((e) => e.label === 'Mudar de conta'))
      throw Error('Não troque de conta durante a sessão.')
    if (android) {
      if (tiktokAndroid.isAccountPicker(els)) {
        const account = tiktokAndroid.pickAccount(els, alvo, handle, !!progress.started)
        if (!account) throw Error(`Na lista de contas, use somente ${progress.started ? '' : `"@${handle}" ou `}"Fechar".`)
        watched = ''
        tapControl(account)
        return clock()
      }
      if (!hits.some(isDismissal) && !tiktokAndroid.canNavigate(els, hits, !!progress.started))
        throw Error('Toque indisponível. Confira a tela com ler e ver e procure outro caminho.')
    }
    const picker = instagram && ig.isAccountPicker(els)
    if (hits.some(requiresConsent)) throw Error('Não aceite termos ou permissões nem abra os ajustes. Consulte as saídas em ler.')
    if (!picker && hits.some(isDismissal)) return dismiss(els, hits)
    if (
      alvo.includes('=') ||
      (instagram && !ig.canNavigate(els, hits, handle, !!progress.started)) ||
      (!point && !hits.length) ||
      hits.some((e) =>
        /^(curtir vídeo|vídeo curtido|seguir |publicar|enviar|compartilhar vídeo|adicionar aos favoritos|editar perfil|editar$|sair da conta)/i.test(
          e.label || '',
        ),
      )
    ) {
      if (picker) throw Error(progress.started
        ? 'A sessão já começou. Feche o seletor sem trocar de conta.'
        : `Seleção indisponível. Use "@${handle}" se houver uma única opção correspondente ou feche o seletor.`)
      const options = exits(els).map((e) => e.label)
      throw Error(options.length
        ? `Toque indisponível. Confira se pode dispensar a janela com ${options.join(' ou ')}.`
        : 'Toque indisponível. Confira a tela com ler e ver e procure outro caminho. Não repita por coordenadas.')
    }
    if (instagram) watched = ''
    // Mesmo para uma coordenada, o iph deve reencontrar o botão exato se a lista se mover.
    if (picker) tapControl(hits.find((e) => e.role === 'button'))
    else if (instagram && /^reels$/i.test(alvo) && hits.length > 1) {
      const tab = ig.reelsTabPoint(els)
      if (!tab) throw Error('Não encontrei a aba Reels na barra inferior.')
      iph('tap', tab, '--no-wait')
    } else iph('tap', alvo, '--no-wait')
    return clock()
  },
)
const active = () => {
  if (!progress.started || !clock().segundosRestantes) throw Error('Fora do período de navegação.')
}
// A leitura pode levar mais tempo do que ainda resta para navegar.
const activeScreen = () => {
  active()
  const els = screen()
  active()
  return els
}
register('buscar', 'Digita a busca apenas com campo de pesquisa aberto.', { tema: string }, ({ tema }) => {
  const fields = activeScreen()
  const search = android ? tiktokAndroid.isSearch(fields) : instagram ? ig.isSearch(fields) : fields.some((e) => e.role === 'search_field')
    && !fields.some((e) => ['text_field', 'text_view'].includes(e.role))
  if (!search) throw Error('Abra a pesquisa.')
  watched = ''
  const filled = android && tiktokAndroid.clearSearch(fields)
  if (filled) tapControl(filled)
  const typed = runIph('type', tema, '--submit')
  // O iph pode ter colado o texto e retido o Return. Nunca digite de novo às cegas.
  if (instagram && typed.error?.code === 'type_not_verified' && typed.sent === true && typed.submit_sent === false) {
    const key = ig.searchKey(screen(), tema)
    if (!key) throw Error('Não confirmei a pesquisa digitada. Confira a tela antes de continuar.')
    active()
    tapControl(key)
  } else checked(typed)
  progress.searches.push(tema)
  save('Busca por ' + tema)
  return clock()
})
register(
  'assistir',
  `Aguarda de 1 a 45 segundos de reprodução no ${app} e informa o tempo restante. Para assistir por mais tempo, chame de novo.`,
  { segundos: { type: 'integer', minimum: 1, maximum: 45 } },
  async ({ segundos }) => {
    const els = activeScreen()
    const author = verifiable ? currentVideo(els)?.author : els.find((e) => e.role === 'button' && e.label?.startsWith('@'))?.label
    if (!author) throw Error('Vídeo sem autor identificado.')
    // Continuar no mesmo vídeo não conta outro.
    if (watched !== author) progress.videos.push({ author, seconds: 0 })
    save('Assistindo a ' + author)
    const seconds = Math.min(segundos, clock().segundosRestantes)
    await wait(seconds * 1000)
    progress.videos.at(-1).seconds += seconds
    save()
    watched = author
    return { ...clock(), autor: author }
  },
)
register('proximo', 'Passa ao próximo vídeo.', {}, () => {
  activeScreen()
  watched = ''
  iph('swipe', 'up')
  return clock()
})
const likeRequest = 'Solicitando curtida em '
// Uma tentativa sem confirmação também conta: repetir o toque poderia descurtir.
const likeAttempts = new Set(
  progress.events.filter(({ message }) => message.startsWith(likeRequest)).map(({ message }) => message.slice(likeRequest.length)),
)
register('curtir', 'Curte vídeo após reprodução completa confirmada.', { autor: string }, async ({ autor }) => {
  const els = activeScreen()
  const reel = currentVideo(els)
  const available = verifiable ? reel?.author === autor && !reel.liked
    : els.some((e) => e.role === 'button' && e.label === autor && autor.startsWith('@'))
      && els.some((e) => /^Curtir vídeo/i.test(e.label))
  if (!available || watched !== autor || likeAttempts.size >= 5 || likeAttempts.has(autor))
    throw Error('Curtida indisponível.')
  likeAttempts.add(autor)
  save(likeRequest + autor)
  if (verifiable) {
    tapControl(reel.like)
    await wait(600)
    const after = currentVideo(screen())
    if (after?.author !== autor || !after.liked) throw Error('Curtida não confirmada. Não repita o toque.')
  } else {
    iph('tap', 'role=button label~="Curtir vídeo"', '--no-wait')
  }
  progress.likes.push(autor)
  save(verifiable ? 'Curtida confirmada em ' + autor : undefined)
  return clock()
})
const postInstagramComment = async (comments, message) => {
  // A folha de comentários pode ocultar o Reel. Abra somente o botão dele, já reconferido.
  tapControl(comments)
  watched = ''
  await wait(900)
  const emptyField = () => {
    const field = ig.commentField(activeScreen(), handle)
    if (!field || (field.value && field.value !== field.label)) throw Error('Campo de comentário ausente ou com rascunho.')
    return field
  }
  const field = emptyField()
  if (!field.focused) {
    tapControl(field)
    // A abertura do teclado pode deixar a leitura pendente. Só digite no campo vazio e em foco.
    if (!emptyField().focused) throw Error('O campo de comentário não recebeu o foco.')
  }
  const typed = runIph('type', message)
  if (typed.outcome === 'pending' || typed.error?.code === 'ax_timeout')
    throw Error('Não foi possível conferir a digitação. Verifique o rascunho e não repita o envio.')
  if (checked(typed).value !== message) throw Error('Texto divergente. Revise o rascunho.')
  const els = screen()
  const publish = ig.publishButton(els)
  if (!publish || ig.commentField(els, handle)?.value !== message) throw Error('Não conferi o rascunho ou o botão de publicar.')
  active()
  tapControl(publish)
}
const postAndroidComment = async (comments, message) => {
  tapControl(comments)
  watched = ''
  await wait(1500)
  const field = tiktokAndroid.emptyCommentField(activeScreen())
  if (!field) throw Error('Campo de comentário ausente ou com rascunho.')
  iph('tap', 'role=text_field')
  await wait(900)
  if (!tiktokAndroid.emptyCommentField(activeScreen())?.focused) throw Error('O campo de comentário não recebeu o foco.')
  iph('type', message)
  const publish = tiktokAndroid.publishButton(screen(), message)
  if (!publish) throw Error('Não conferi o rascunho ou o botão de publicar.')
  active()
  const { x, y, w, h } = publish.frame
  iph('tap', `${Math.round(x + w / 2)},${Math.round(y + h / 2)}`)
}
register(
  'comentar',
  'Solicita aprovação no painel. Só digita e envia o texto após aprovação. Feche os comentários e volte ao vídeo antes de chamar.' +
    (android ? ' Escreva sem emojis.' : ''),
  { autor: string, legenda: string, comentario: string },
  async (suggestion) => {
    // Quem aprova precisa ver exatamente o texto que o Android consegue digitar.
    const data = android ? { ...suggestion, comentario: toTypeable(suggestion.comentario) } : suggestion
    active()
    if (progress.comments.length >= 2) throw Error('Limite de sugestões atingido.')
    const verify = () => {
      const els = activeScreen()
      const reel = currentVideo(els)
      const correctVideo = verifiable ? reel?.author === data.autor
        : els.some((e) => e.label === data.autor) && els.some((e) => e.role === 'text_field')
      if (
        watched !== data.autor ||
        !data.autor.startsWith('@') ||
        !correctVideo ||
        !els.some((e) => e.label?.includes(data.legenda))
      )
        throw Error('Não conferi o autor, a legenda e os comentários.')
      return reel?.comments
    }
    verify()
    const id = randomUUID()
    progress.comments.push({ ...data, id, posted: false })
    progress.pending = { ...data, id }
    save('Aguardando aprovação para ' + data.autor)
    const file = 'decision-' + id
    for (let i = 0; i < 90 && !existsSync(file); i++) {
      check()
      await wait(500)
    }
    delete progress.pending
    const approved = existsSync(file) && readFileSync(file, 'utf8') === 'approve'
    save(approved ? 'Comentário aprovado' : 'Comentário ignorado')
    if (!approved) return 'Não publicar.'
    active()
    const comments = verify()
    if (instagram) {
      await postInstagramComment(comments, data.comentario)
    } else if (android) {
      await postAndroidComment(comments, data.comentario)
    } else {
      iph('tap', 'role=text_field', '--no-wait')
      if (iph('type', data.comentario).value !== data.comentario) throw Error('Texto divergente. Revise o rascunho.')
      if (!screen().some((e) => e.label === 'Publicar comentário')) throw Error('Botão de publicar ausente.')
      iph('tap', 'role=button label="Publicar comentário"', '--no-wait')
    }
    await wait(1500)
    if (!verifiable && screen().some((e) => e.label?.startsWith('Leia ou adicione comentários'))) {
      iph('tap', 'role=button label~="Leia ou adicione comentários"', '--no-wait')
      await wait(1200)
    }
    progress.comments.at(-1).posted = screen().some((e) => e.role === 'text' && e.label === data.comentario)
    save('Conferência de comentário concluída')
    return progress.comments.at(-1).posted
  },
)
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  let result
  try {
    if (method === 'initialize')
      result = {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'ugc', version: '1.0.0' },
      }
    else if (method === 'tools/list') result = { tools }
    else if (method === 'tools/call') {
      check()
      const tool = tools.find((t) => t.name === params.name)
      if (!tool) throw Error('Ferramenta desconhecida.')
      for (const [key, spec] of Object.entries(tool.inputSchema.properties)) {
        const v = params.arguments?.[key]
        if (spec.type === 'integer') {
          if (!Number.isInteger(v) || v < spec.minimum || v > spec.maximum)
            throw Error(`Informe um número inteiro de ${spec.minimum} a ${spec.maximum} para ${key}.`)
        } else if (typeof v !== spec.type || (spec.type === 'string' && (!v.trim() || v.length > 300 || v.startsWith('-')))) {
          throw Error('Parâmetro inválido.')
        }
      }
      const value = await actions[tool.name](params.arguments || {})
      result = value?.content ? value : text(value)
    } else result = {}
  } catch (error) {
    result = { ...text(error.message), isError: true }
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
}
