import { latestBatch } from '@/server/iphone-runner'
import { type PhoneTarget, capturePhone } from '@/server/phone-device'

const CAPTURE_TIMEOUT_MS = 8000

let pending: Promise<Buffer<ArrayBuffer>> | null = null

/** O celular em uso. A tela só pode ser vista enquanto uma conta está rodando. */
export const visiblePhone = (): PhoneTarget | null => {
  const batch = latestBatch()
  return batch?.active && batch.jobs.some(({ status }) => status === 'running') ? batch : null
}

/** Abas abertas ao mesmo tempo dividem a mesma captura, para não disputar o celular com o agente. */
export const captureScreen = (phone: PhoneTarget): Promise<Buffer<ArrayBuffer>> => {
  pending ??= capturePhone(phone, CAPTURE_TIMEOUT_MS).finally(() => { pending = null })
  return pending
}
