import { ArrowUpRightIcon, FlameIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { PersonaActions } from '@/components/persona-actions'
import { Portrait } from '@/components/portrait'
import { Badge } from '@/components/ui/badge'
import { WarmupBadge } from '@/components/warmup-badge'
import { accountLabel, profileUrl } from '@/lib/format'
import { platforms } from '@/lib/platform'
import type { Persona } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { WarmupOverview } from '@/server/warmup-overview'

interface Tab {
  href: string
  label: string
  showNetwork?: boolean
}

interface PersonaHeaderProps {
  persona: Persona
  portrait: string | null
  /** Aquecimento de cada conta da persona. */
  warmups: WarmupOverview[]
  currentPath: string
}

/** Cabeçalho igual nas duas páginas da persona, com as abas que levam de uma à outra. */
export const PersonaHeader = ({ persona, portrait, warmups, currentPath }: PersonaHeaderProps): ReactNode => {
  const byPlatform = Map.groupBy(warmups, ({ account }) => account.platform)
  const tabs: Tab[] = [
    { href: `/personas/${persona.id}`, label: byPlatform.has('tiktok') ? 'Desempenho' : 'Persona' },
    ...warmups.map(({ account }) => ({
      href: `/aquecimento/${account.id}`,
      showNetwork: warmups.length > 1,
      label: warmups.length === 1 ? 'Aquecimento'
        : byPlatform.get(account.platform)?.length === 1 ? platforms[account.platform].name : accountLabel(account),
    })),
  ]
  return (
    <div className={cn('panel flex flex-col gap-4 px-4 pt-4 @xl/main:px-5 @xl/main:pt-5', tabs.length === 1 && 'pb-5')}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 @xl/main:items-start @xl/main:gap-x-5">
        <div className={cn('h-16 w-13 overflow-hidden rounded-xl @xl/main:row-span-2 @xl/main:h-24 @xl/main:w-20', persona.status === 'paused' && 'opacity-70 grayscale dark:opacity-90')}>
          <Portrait personaId={persona.id} name={persona.name} file={portrait} className="rounded-xl" />
        </div>
        <h1 className="font-heading text-xl leading-tight font-bold tracking-[-0.03em] wrap-anywhere @xl/main:self-end @xl/main:text-2xl">{persona.name}</h1>
        <PersonaActions persona={persona} />
        <div className="col-span-full flex min-w-0 flex-col gap-2 empty:hidden @xl/main:col-span-2 @xl/main:col-start-2">
          <ul className="flex flex-col gap-1.5">
            {warmups.map(({ account, assessment }) => (
              <li key={account.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <a href={profileUrl(account)} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                  <span className="wrap-anywhere">{accountLabel(account)}</span><ArrowUpRightIcon aria-hidden className="size-4 shrink-0" />
                </a>
                <WarmupBadge state={assessment.state} />
              </li>
            ))}
          </ul>
          {persona.status === 'paused' && <Badge variant="secondary">Pausada</Badge>}
        </div>
      </div>
      {tabs.length > 1 && (
        <nav aria-label={`Páginas de ${persona.name}`} className="flex flex-wrap gap-x-3 border-t @xs/main:gap-x-4 @xl/main:gap-x-6">
          {tabs.map(({ href, label, showNetwork }) => (
            <Link
              key={href}
              to={href}
              aria-current={href === currentPath ? 'page' : undefined}
              className={cn(
                'relative flex h-11 min-w-0 max-w-full items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors duration-150 hover:text-primary',
                href === currentPath && 'text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary',
              )}
            >
              {showNetwork && <>
                <FlameIcon aria-hidden className="hidden size-4 shrink-0 @xs/main:block @xl/main:hidden" />
                <span className="sr-only @xl/main:not-sr-only">Aquecimento ·</span>
              </>}
              <span className="truncate">{label}</span>
            </Link>
          ))}
        </nav>
      )}
    </div>
  )
}
