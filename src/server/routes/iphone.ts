import { z } from 'zod'
import { readLog } from '@/server/iphone-files'
import { checkCli, controlBatch, latestBatch, resumeBatch, startBatch } from '@/server/iphone-runner'
import { captureScreen, visiblePhone } from '@/server/iphone-screen'
import { phoneDevices } from '@/lib/iphone'
import { phoneCommandSchema, phoneDeviceSchema } from '@/schemas/iphone'

const local = (request: Request): boolean => {
  const host = request.headers.get('host')
  return (
    !!host &&
    /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) &&
    (!request.headers.has('origin') || request.headers.get('origin') === 'http://' + host) &&
    (!request.headers.has('sec-fetch-site') || request.headers.get('sec-fetch-site') === 'same-origin')
  )
}
const reject = (error: unknown, status = 409): Response =>
  Response.json({ error: error instanceof Error ? error.message : 'Operação indisponível.' }, { status })

export const getPhone = async (request: Request): Promise<Response> => {
  if (!local(request)) return reject(Error('Acesso local necessário.'), 403)
  try {
    const params = new URL(request.url).searchParams
    if (params.has('check')) await checkCli(phoneDeviceSchema.catch('iphone').parse(params.get('device')))
    return Response.json({ batch: latestBatch() })
  } catch (error) {
    return reject(error)
  }
}

/** Log do Codex de uma conta da fila. */
export const getPhoneLog = (request: Request, id: string): Response => {
  if (!local(request)) return reject(Error('Acesso local necessário.'), 403)
  // O id vira nome de pasta.
  if (!z.uuid().safeParse(id).success) return reject(Error('Sessão inválida.'), 400)
  return Response.json({ entries: readLog(id) })
}

/** Imagem da tela do celular neste instante. */
export const getPhoneScreen = async (request: Request): Promise<Response> => {
  if (!local(request)) return reject(Error('Acesso local necessário.'), 403)
  const phone = visiblePhone()
  if (!phone) return reject(Error('Nenhuma sessão em andamento no celular.'))
  try {
    return new Response(await captureScreen(phone), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } })
  } catch (error) {
    const name = phoneDevices[phone.device]
    console.error(`Falha ao capturar a tela do ${name}`, error)
    return reject(Error(`Não foi possível capturar a tela do ${name}.`), 503)
  }
}

export const postPhone = async (request: Request): Promise<Response> => {
  if (!local(request) || request.headers.get('content-type') !== 'application/json')
    return reject(Error('Origem ou formato inválido.'), 403)
  const parsed = phoneCommandSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reject(Error('Confira a seleção, a duração e o prompt.'), 400)
  try {
    const data = parsed.data
    if (data.action === 'start')
      return Response.json({ batch: await startBatch(data.ids, data.minutes, data.prompt, data.maxMinutes, data.device) }, { status: 202 })
    if (data.action === 'resume') await resumeBatch(data.id)
    else controlBatch(data.id, data.action, data.suggestion)
    return Response.json({ batch: latestBatch() })
  } catch (error) {
    return reject(error)
  }
}
