// Em alguns perfis o TikTok omite “Mudar de conta” da árvore de acessibilidade.
// A outra versão tem controles de edição e a aba privada do próprio perfil.
// No Android, só o próprio perfil tem o botão de editar. O @ fica logo acima dos contadores, sem a palavra Privado.
// No iPhone, a lista de contas fica fora da árvore de acessibilidade e só aparece na captura.
// Com ela aberta, o perfil continua na leitura, mas sem a barra do topo e sem as abas.
export const accountListOpen = (els) => {
  const button = (name) => els.some((e) => e.role === 'button' && e.label?.trim() === name)
  return button('Mudar de conta') && !button('Menu') && !button('Perfil')
}

export const profile = (els, handle, android = false) => {
  const labels = els.map((e) => e.label?.trim() ?? '')
  const button = (name) => els.some((e, i) => e.role === 'button' && labels[i] === name)
  const editable = button('Editar') || button('Editar perfil')
  const own = button('Mudar de conta') || (editable && (android || (button('Menu') && labels.includes('Privado'))))
  const onProfile = own && !labels.includes('feedcells') && !labels.includes('Adicionar conta')
  // Abaixo dos contadores pode haver outro @ na bio ou em uma publicação.
  const counters = android ? /^(?:[\d.,]+\s*(?:mil|mi|k|m)?,?\s*)?(?:Seguindo|Seguidores|Curtidas)$/i
    : /,\s*(Seguindo|Seguidores|Curtidas),?$|^(Publicações|Privado|Favoritos|Curtido)$/i
  const end = labels.findIndex((label) => counters.test(label))
  const names = labels.slice(0, end < 0 ? labels.length : end).filter((label, i) =>
    ['text', 'button'].includes(els[i].role) && /^@[a-z0-9._]{2,24}$/i.test(label))
  const expected = '@' + handle
  const found = names.length === 1 ? names[0].toLowerCase() : undefined
  if (!onProfile) {
    const message = found === expected && !labels.includes('feedcells')
      ? `Li ${expected}, mas a tela não confirmou o perfil. ${android ? 'Não encontrei o botão “Editar”.'
        : 'Não encontrei “Mudar de conta” nem os controles “Editar”, “Menu” e “Privado” juntos.'}`
      : `Abra o perfil de ${expected} no TikTok antes de iniciar.`
    return { onProfile, issue: { kind: 'profile_unconfirmed', message } }
  }
  if (!found) return { onProfile, issue: {
    kind: 'profile_unconfirmed', message: `Não identifiquei um único @ no cabeçalho do perfil. Confira ${expected}.`,
  } }
  if (found !== expected) return { onProfile, issue: {
    kind: 'profile_mismatch', message: `Encontrei ${found} no perfil do TikTok. A sessão é de ${expected}.`,
  } }
  return { onProfile }
}
