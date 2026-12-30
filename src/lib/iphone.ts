import type { Platform } from '@/lib/platform'

export const phoneDevices = { iphone: 'iPhone', android: 'Android' } as const

export type PhoneDevice = keyof typeof phoneDevices

/** Redes que ainda não têm sessão automática em cada celular. */
export const unsupportedPlatforms: Record<PhoneDevice, readonly Platform[]> = { iphone: [], android: ['instagram'] }

export interface PhoneAccount {
  id: number
  platform: Platform
  handle: string
  reason: string
  today: number
}

export interface Suggestion {
  id: string
  autor: string
  legenda: string
  comentario: string
}

export interface PhoneProgress {
  platform?: Platform
  handle?: string
  verifiedAt?: number
  /** Zero até o perfil ser confirmado. */
  started: number
  /** Segundos de navegação já feitos quando a sessão parou. */
  elapsed?: number
  likes: string[]
  comments: (Suggestion & { posted: boolean })[]
  searches: string[]
  /** Vídeos que o agente parou para ver, na ordem. Execuções antigas não guardavam. */
  videos?: { author: string; seconds: number }[]
  events: { at: number; message: string }[]
  pending?: Suggestion
  warning: string
  issue?: { kind: 'profile_unconfirmed' | 'profile_mismatch' | 'read_failed'; message: string; at: number }
}

export const phoneRetryDelays = [3000, 8000] as const
/** Queda de internet ou do cabo costuma levar mais tempo para voltar. */
export const phoneOfflineDelays = [3000, 30_000, 120_000] as const

export interface PhoneJob {
  id: string
  accountId: number
  platform: Platform
  handle: string
  minutes: number
  status: 'queued' | 'running' | 'retrying' | 'done' | 'failed' | 'stopped'
  detail: string
  attempt?: number
  /** Depende do motivo da última falha. */
  maxAttempts?: number
  retryAt?: number
  /** O relatório da ponte é substituído ao retomar. As falhas ficam na própria fila. */
  failures?: PhoneProgress['events']
  progress?: PhoneProgress
}

export interface PhoneBatch {
  id: string
  created: number
  device: PhoneDevice
  /** Aparelho escolhido ao iniciar. Só o Android usa. */
  serial?: string
  /** Duração fixa ou início do intervalo escolhido. */
  minutes: number
  maxMinutes?: number
  prompt: string
  jobs: PhoneJob[]
  active: boolean
  /** Processo que roda a fila, separado do painel. */
  pid?: number
  /** A fila parou antes do fim e pode continuar. */
  resumable?: boolean
  stopping: boolean
}

export const defaultPrompt =
  'Priorize vídeos do tema da persona. Se o feed fugir do tema, busque assuntos ligados a ele. Sugira até dois comentários específicos e naturais por conta.'
