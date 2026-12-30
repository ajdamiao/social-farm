# Sessões no iPhone

A fila, as tentativas e as aprovações valem também para o Android. Veja [o que muda no Android](android.md).

Prepare o Codex e o iPhone com `pnpm configurar`. Se o aparelho não responder, confira com `iph doctor`, sempre com a fila parada. O painel usa o iPhone padrão do `iph`. Deixe-o desbloqueado, com as contas já conectadas nos respectivos apps e livre para uso exclusivo da fila.

Em **Aquecimento → Iniciar sessão**, selecione as contas e ajuste o prompt. Em **Minutos por conta**, arraste os dois controles da barra ou digite os valores nas pontas. O intervalo precisa ter pelo menos 1 minuto de diferença. O painel sorteia uma duração por conta, incluindo os extremos. A escala aumenta ao chegar ao fim da barra. Para navegar por exatamente 3 minutos em cada conta, marque **Tempo fixo** e escolha `3`.

A fila aceita contas das duas redes na ordem de seleção, uma por vez. O painel escolhe o app pelo cadastro. Contas pausadas, aquecidas, com aviso recente ou duas sessões no dia ficam indisponíveis. O painel confere as regras novamente a cada troca.

No TikTok, o relógio só começa quando a ponte encontra o @ da conta no cabeçalho do próprio perfil. Ela reconhece o botão **Mudar de conta** ou a combinação de **Editar**, **Menu** e **Privado**. O @ de um vídeo ou da biografia não vale como confirmação.

No Instagram, o agente abre o perfil, confere o nome de usuário e só então inicia a contagem. Ele navega pelos Reels, pode buscar temas em Explorar e confere as curtidas no próprio vídeo. Ao fim do tempo, volta ao perfil. Sem a confirmação final da conta, a sessão fica fora do histórico.

Se aparecer **Apresentamos a Meta AI**, o painel tenta fechar a apresentação com um gesto para baixo, sem tocar em **Continuar** nem aceitar os termos. Se a apresentação continuar aberta, a sessão pode ser retomada depois de fechá-la. Um alerta de segurança do Instagram continua bloqueando a conta.

A execução usa a autenticação local do Codex CLI. O Codex recebe o perfil, o prompt, as leituras e as capturas do app da sessão para analisar a tela. A ponte em `scripts/iphone-session.mjs` chama o `iph`. A configuração pessoal do Codex não é carregada. O painel não solicita nem salva tokens. A fila roda em um processo separado (`scripts/iphone-worker.mjs`) e continua se você fechar a aba, o painel ou o terminal. Enquanto ela roda, o Mac não dorme sozinho.

O agente pode solicitar até cinco curtidas por conta, uma por autor. Para comentários, revise autor, legenda e texto no painel. Sem aprovação em 45 segundos, a sugestão expira. Enquanto uma conta roda, a tela mostra o iPhone ao vivo, a etapa, o que o agente está fazendo e quantos vídeos já viu. A imagem vem de uma ou duas capturas por segundo do `iph`, só com a aba à vista, e não fica salva. **Parar fila** interrompe a execução e cancela novas tentativas sem desfazer ações já enviadas. O painel só soma sessões concluídas com perfil e tempo verificados. Os números de vídeos e curtidas vêm do relatório do agente. O histórico fica no SQLite e os arquivos de trabalho em `data/iphone/`.

## Quando uma conta falha

Quando aparece uma tela diferente, o Codex compara a imagem com os controles disponíveis e escolhe outro caminho para chegar ao perfil, aos vídeos ou à conferência final. Em janelas opcionais, pode usar **Pular** ou **Agora não**. A ponte confere se a tela mudou e bloqueia a repetição do mesmo toque sem efeito. O agente deve deixar de lado uma ação opcional que falhou e seguir a sessão.

Se o Codex não encontrar uma saída segura ou tentar três caminhos diferentes sem avançar, ele registra o obstáculo e o que tentou. A fila fornece esse histórico na próxima tentativa. Login, captcha, restrições e divergência de conta interrompem o fluxo.

Quando uma sessão termina incompleta por qualquer motivo que não seja uma restrição, a fila tenta de novo após 3 segundos e, se necessário, após mais 8 segundos. O painel mostra o motivo, o horário da próxima tentativa e as falhas anteriores em **Atividade**. A espera não conta como navegação. Se a sessão já começou, a fila só tenta de novo com a conversa salva e volta a conferir o perfil antes de religar o relógio. Se as três tentativas falharem, a conta fica pendente e a fila segue para a próxima.

Antes de cada tentativa, a fila confere se o iPhone responde. Sem o iPhone ou sem conexão com o Codex, ela espera 3 segundos, 30 segundos e 2 minutos. Se não voltar, a fila para, porque as outras contas também falhariam.

Um perfil divergente, um aviso de segurança, o limite de uso do Codex ou um erro desconhecido param a fila inteira. Comunicados do app que não impedem o uso, como o de que um Reel foi compartilhado no Facebook, não contam como aviso. A opção **Retomar** ignora as contas já concluídas.

**Log do Codex** mostra o que o agente disse e cada ferramenta que chamou. Se a fila parar antes do fim, **Retomar** continua a mesma conversa do Codex, com o relógio de onde parou, e segue para as contas que faltam. Depois de 2 horas, a conta interrompida recomeça do zero. Contas com aviso do app não são retomadas. As conversas ficam no histórico do Codex deste Mac. Se a fila nem começar, veja `fila.log` na pasta da primeira conta, em `data/iphone/`.

## Registrar por um agente ou script

Use `"platform": "instagram"` para o Instagram. O valor `"tiktok"` é o padrão quando o campo é omitido. Execute o comando neste Mac com o painel aberto.

```bash
curl -X POST http://127.0.0.1:4477/api/aquecimentos -H 'content-type: application/json' -d '{
  "platform": "instagram",
  "handle": "@nomedaconta",
  "startedAt": "2026-12-28T13:00",
  "minutes": 15,
  "videosWatched": 20, "videosPartial": 6, "likes": 8, "comments": 1, "follows": 2, "saves": 4,
  "searches": "receitas rápidas, organização da casa",
  "notes": "O que foi feito, com os perfis",
  "warning": ""
}'
```

`handle`, `startedAt` e `minutes` são obrigatórios. Use `videosWatched` para vídeos vistos até o fim e `videosPartial` para os vistos em parte. Conte cada reprodução em apenas uma categoria e ignore itens pulados ou sem reprodução confirmada. Repetir a mesma conta e horário devolve 409 e não duplica. Um dado inválido devolve 400 e a mensagem começa pelo nome do campo, como `likes: Use zero ou mais.`
