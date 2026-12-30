# Sessões no Android

Funcionam no macOS e no Windows, só para o TikTok. A fila, as novas tentativas, a retomada e a aprovação de comentários são as mesmas das [sessões no iPhone](iphone.md).

Testado em um Moto E13 com Android 13, conectado a um PC com Windows 11. Outras versões do Android ou do TikTok podem mostrar botões com nomes diferentes.

## Preparar o aparelho

1. Em **Configurações → Sobre o telefone**, toque sete vezes em **Número da versão**.
2. Em **Opções do desenvolvedor**, ligue a **Depuração USB**. Em aparelhos Xiaomi, ligue também **Depuração USB (Configurações de segurança)**, que libera os toques.
3. Conecte o cabo e toque em **Permitir** na tela do celular.
4. Rode `pnpm configurar android`.

Deixe o aparelho em português, desbloqueado, com a tela acesa e livre para uso exclusivo da fila. Com mais de um Android conectado, indique qual usar ao abrir o painel: `ANDROID_SERIAL=número pnpm dev` no Mac ou `$env:ANDROID_SERIAL='número'; pnpm dev` no PowerShell. O número aparece em `adb devices`.

Em **Aquecimento → Iniciar sessão**, escolha **Android**.

## O que muda em relação ao iPhone

- **Conta:** o relógio só começa quando o @ aparece no cabeçalho do próprio perfil, com o menu e a aba de vídeos privados. Na lista de contas, o agente só pode escolher a conta da sessão, e só antes de começar.
- **Fim da sessão:** a ponte confere o perfil de novo. Sem essa confirmação, a sessão não entra no histórico.
- **Curtidas:** só contam quando o botão muda para curtido.
- **Comentários:** o `adb` não digita emojis. O texto pode ter acentos.
- **Instagram:** ainda não tem sessão automática no Android. As contas aparecem como indisponíveis.

## Como funciona

A ponte usa o `adb` para abrir o app, tocar, digitar e capturar a tela. Para ler os botões, copia um leitor de 3 KB para a pasta temporária do aparelho, sem instalar nenhum app. O código dele está em [`scripts/android-reader`](../scripts/android-reader/README.md).
