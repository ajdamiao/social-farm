import { type ReactNode, useEffect, useState } from 'react'
import { LiveDot } from '@/components/live-dot'
import { PhoneHistory } from '@/components/phone-history'
import { usePhoneQueue } from '@/components/phone-queue'
import { PhoneScreen } from '@/components/phone-screen'
import { Portrait } from '@/components/portrait'
import { Stat } from '@/components/stat'
import { Button } from '@/components/ui/button'
import { accountLabel, formatCount, formatDuration } from '@/lib/format'
import { phoneDevices, phoneRetryDelays, type PhoneBatch, type PhoneJob, type Suggestion } from '@/lib/iphone'
import { type PhoneMoment, type PhoneStage, phoneMoment } from '@/lib/phone-progress'
import { cn } from '@/lib/utils'
import type { WarmupOverview } from '@/server/warmup-overview'

const useNow = (): number => {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return now
}

interface PhoneProfileProps {
  job: PhoneJob
  warmup: WarmupOverview | undefined
  className?: string
}

/** De quem é a sessão. A conta pode ter saído do painel depois da execução. */
export const PhoneProfile = ({ job, warmup, className }: PhoneProfileProps): ReactNode => (
  <div className="flex min-w-0 items-center gap-3">
    <span className={cn('size-9 shrink-0 overflow-hidden rounded-full [&>*]:rounded-full', className)}>
      <Portrait personaId={warmup?.persona.id ?? job.accountId} name={warmup?.persona.name ?? job.handle} file={warmup?.portrait ?? null} />
    </span>
    <div className="min-w-0">
      <h3 className="truncate font-medium">{warmup?.persona.name ?? accountLabel(job)}</h3>
      {warmup && <p className="truncate text-muted-foreground">{accountLabel(job)}</p>}
    </div>
  </div>
)

const stages: { id: PhoneStage; label: string; className: string }[] = [
  { id: 'profile', label: 'Perfil', className: 'flex-1' },
  { id: 'browse', label: 'Navegação', className: 'flex-3' },
  { id: 'check', label: 'Revisão', className: 'flex-1' },
]

interface StagesProps {
  moment: PhoneMoment
}

/** O trecho do meio enche com o tempo de navegação; os outros dois não têm duração conhecida. */
const Stages = ({ moment: { stage, elapsedSeconds, totalSeconds } }: StagesProps): ReactNode => {
  const current = stages.findIndex(({ id }) => id === stage)
  return (
    <ol className="flex gap-1.5">
      {stages.map(({ id, label, className }, index) => {
        const filled = index < current ? 1 : index > current ? 0 : id === 'browse' ? elapsedSeconds / totalSeconds : 0.5
        return (
          <li key={id} aria-current={index === current ? 'step' : undefined} className={cn('min-w-0', className)}>
            <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-foreground/8">
              <div style={{ width: `${filled * 100}%` }} className="h-full rounded-full bg-warm transition-[width] duration-1000 ease-linear" />
            </div>
            <span className={cn('mt-1.5 block truncate text-xs', index === current ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

interface CommentReviewProps {
  batch: PhoneBatch
  suggestion: Suggestion
}

/** Nenhum comentário sai sem a aprovação de quem está no painel. */
const CommentReview = ({ batch, suggestion }: CommentReviewProps): ReactNode => {
  const { busy, send } = usePhoneQueue()
  const disabled = busy || batch.stopping
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg bg-muted p-3">
      <p className="text-muted-foreground">{suggestion.autor} · {suggestion.legenda}</p>
      <blockquote className="font-medium">{suggestion.comentario}</blockquote>
      <div className="flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => void send({ action: 'approve', id: batch.id, suggestion: suggestion.id })}>Aprovar e publicar</Button>
        <Button variant="outline" disabled={disabled} onClick={() => void send({ action: 'skip', id: batch.id, suggestion: suggestion.id })}>Ignorar</Button>
      </div>
    </div>
  )
}

interface PhoneLiveProps {
  batch: PhoneBatch
  job: PhoneJob
  warmup: WarmupOverview | undefined
}

/** A conta que está no celular agora: a tela, o que está acontecendo e o que já foi feito. */
export const PhoneLive = ({ batch, job, warmup }: PhoneLiveProps): ReactNode => {
  const moment = phoneMoment(job, useNow())
  const attempt = job.attempt && job.attempt > 1 ? `Tentativa ${job.attempt} de ${job.maxAttempts ?? phoneRetryDelays.length + 1} · ` : ''
  return (
    <div className="grid gap-6 @2xl/main:grid-cols-[13rem_minmax(0,1fr)] @2xl/main:gap-8">
      <PhoneScreen name={phoneDevices[batch.device]} className="mx-auto w-52" />
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <PhoneProfile job={job} warmup={warmup} className="size-12" />
          <p className="shrink-0 text-muted-foreground tabular-nums">
            <span className="text-2xl font-semibold text-foreground">{formatDuration(moment.elapsedSeconds)}</span> de {formatDuration(moment.totalSeconds)}
          </p>
        </div>
        <Stages moment={moment} />
        <p role="status" className="flex gap-2.5 text-lg/7 font-medium wrap-anywhere tabular-nums">
          <span className="flex h-7 items-center"><LiveDot active={!batch.stopping} /></span>
          {batch.stopping ? 'Interrompendo a sessão' : attempt + moment.activity}
        </p>
        {job.progress?.pending && <CommentReview batch={batch} suggestion={job.progress.pending} />}
        <dl className="grid grid-cols-2 gap-4 border-y py-4 @md/main:grid-cols-4">
          <Stat label={moment.videos === 1 ? 'Vídeo visto' : 'Vídeos vistos'} value={formatCount(moment.videos)} />
          <Stat label={moment.likes === 1 ? 'Curtida' : 'Curtidas'} value={formatCount(moment.likes)} />
          <Stat label={moment.comments === 1 ? 'Comentário' : 'Comentários'} value={formatCount(moment.comments)} />
          <Stat label={moment.searches === 1 ? 'Busca' : 'Buscas'} value={formatCount(moment.searches)} />
        </dl>
        <PhoneHistory job={job} live />
      </div>
    </div>
  )
}
