import type { ConnectedDevice, Device } from '@/lib/device'
import type { PhoneAccount } from '@/lib/iphone'
import type { Platform } from '@/lib/platform'
import { type Schedule, type ScheduleRun, startOfWeek } from '@/lib/schedule'
import type { WarmupRule } from '@/lib/types'
import type { WarmupState } from '@/lib/warmup'
import { connectedDevices, matchDevices } from '@/server/devices'
import { latestBatch, phoneAccount } from '@/server/iphone-runner'
import { type Navigation, getNavigation } from '@/server/navigation'
import { type PersonaOverview, listOverviews, listStaleAccountIds } from '@/server/overview'
import { latestScheduleAlert, listDevices, listScheduleRuns, listSchedules } from '@/server/store'
import { type WarmupOverview, listWarmups, needsWarmupToday } from '@/server/warmup-overview'

// O que cada tela recebe. Tudo aqui vira JSON, então nada de Date ou Map.

export interface PanelScreen {
  navigation: Navigation
  staleAccountIds: number[]
}

export const panelScreen = (): PanelScreen => ({ navigation: getNavigation(), staleAccountIds: listStaleAccountIds() })

export interface HomeScreen {
  personas: {
    overview: PersonaOverview
    /** A conta da persona que mais precisa de atenção. */
    warmup: WarmupState | null
  }[]
}

export const homeScreen = (days: number | null): HomeScreen => {
  const { warmups } = listWarmups()
  return {
    personas: listOverviews(days).map((overview) => ({
      overview,
      // A lista vem com a conta mais urgente primeiro.
      warmup: warmups.find(({ persona }) => persona.id === overview.persona.id)?.assessment.state ?? null,
    })),
  }
}

export interface PersonaScreen {
  overview: PersonaOverview
  warmups: WarmupOverview[]
  devices: Device[]
}

export const personaScreen = (id: string, days: number | null): PersonaScreen | null => {
  const overview = listOverviews(days).find(({ persona }) => String(persona.id) === id)
  if (!overview) return null
  const warmups = listWarmups().warmups.filter(({ persona }) => persona.id === overview.persona.id)
  return { overview, warmups, devices: listDevices() }
}

export interface WarmupScreen {
  rule: WarmupRule
  warmups: WarmupOverview[]
  /** Quantas contas ainda falta aquecer hoje. */
  pendingToday: number
  phoneAccounts: PhoneAccount[]
  devices: Device[]
}

export const warmupScreen = (): WarmupScreen => {
  const { rule, warmups } = listWarmups()
  return {
    rule, warmups, pendingToday: warmups.filter(needsWarmupToday).length, phoneAccounts: warmups.map(phoneAccount),
    devices: listDevices(),
  }
}

export interface WarmupAccountScreen {
  rule: WarmupRule
  warmup: WarmupOverview
  /** Todas as contas da mesma persona, inclusive esta. */
  personaWarmups: WarmupOverview[]
}

export const warmupAccountScreen = (id: string): WarmupAccountScreen | null => {
  const { rule, warmups } = listWarmups()
  const warmup = warmups.find(({ account }) => String(account.id) === id)
  if (!warmup) return null
  return { rule, warmup, personaWarmups: warmups.filter(({ persona }) => persona.id === warmup.persona.id) }
}

export interface DeviceAccount {
  id: number
  platform: Platform
  handle: string
  persona: string
  device: Device | null
}

export interface DevicesScreen {
  devices: (Device & { accountIds: number[]; connected: boolean; problem: string | null })[]
  /** Ligados ao Mac e ainda sem cadastro. */
  available: ConnectedDevice[]
  accounts: DeviceAccount[]
}

export const devicesScreen = async (): Promise<DevicesScreen> => {
  const connected = await connectedDevices()
  const devices = listDevices()
  const { saved, available } = matchDevices(devices, connected)
  const accounts = listWarmups().warmups.map(({ account, persona, device }): DeviceAccount => (
    { id: account.id, platform: account.platform, handle: account.handle, persona: persona.name, device }
  ))
  return {
    available, accounts,
    devices: devices.map((device) => ({
      ...device,
      accountIds: accounts.filter((account) => account.device?.id === device.id).map(({ id }) => id),
      connected: saved.has(device.id),
      problem: saved.get(device.id)?.problem ?? null,
    })),
  }
}

export interface AgendaDevice extends Device {
  connected: boolean
  /** O que falta fazer no aparelho para usar. */
  problem: string | null
  /** Contas ligadas a este aparelho, com o motivo de cada uma que hoje ficaria de fora. */
  accounts: PhoneAccount[]
}

export interface AgendaScreen {
  /** `ended`: o agendamento se desligou sozinho porque todos os perfis aqueceram. */
  schedules: (Schedule & { ended: boolean })[]
  devices: AgendaDevice[]
  /** Execuções desta semana, a partir de segunda. */
  runs: ScheduleRun[]
  /** A execução perdida ou com falha que ainda pede atenção. */
  alert: ScheduleRun | null
  /** A fila que a tela de aquecimento mostra, para ligar a execução ao log. */
  latestBatchId: string | null
  queueActive: boolean
}

const ALERT_DAYS = 7

export const agendaScreen = async (now = new Date()): Promise<AgendaScreen> => {
  const devices = listDevices()
  const { saved } = matchDevices(devices, await connectedDevices())
  const { warmups } = listWarmups()
  const accounts = warmups.map(phoneAccount)
  const warm = new Set(warmups.filter(({ assessment }) => assessment.state === 'warm').map(({ account }) => account.id))
  const batch = latestBatch()
  // O agendador só grava o resultado ao conferir a agenda. A execução em andamento mostra a fila como está agora.
  const live = (run: ScheduleRun): ScheduleRun => {
    if (run.status !== 'running' || run.batchId !== batch?.id) return run
    const jobs = batch.jobs.map(({ platform, handle, status, detail }) => ({ platform, handle, status, detail }))
    return { ...run, jobs, total: jobs.length, done: jobs.filter(({ status }) => status === 'done').length }
  }
  return {
    schedules: listSchedules().map((schedule) => ({
      ...schedule,
      ended: !schedule.enabled && schedule.stopWhenWarm && schedule.accountIds.every((id) => warm.has(id)),
    })),
    devices: devices.map((device) => ({
      ...device,
      connected: saved.has(device.id),
      problem: saved.get(device.id)?.problem ?? null,
      accounts: accounts.filter((account) => account.device?.id === device.id),
    })),
    runs: listScheduleRuns(startOfWeek(now).getTime() / 1000).map(live),
    alert: latestScheduleAlert(Math.floor(now.getTime() / 1000) - ALERT_DAYS * 24 * 3600),
    latestBatchId: batch?.id ?? null,
    queueActive: batch?.active ?? false,
  }
}
