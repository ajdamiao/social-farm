import { SmartphoneIcon } from 'lucide-react'
import { type ReactNode, useId, useRef, useState } from 'react'
import { type Control, useController, useWatch } from 'react-hook-form'
import { DialogForm } from '@/components/form/form-dialog'
import { MinutesField } from '@/components/form/minutes-field'
import { TextareaField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { usePhoneQueue } from '@/components/phone-queue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FieldDescription, FieldError, FieldSet, FieldTitle } from '@/components/ui/field'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { type PhoneAccount, type PhoneDevice, defaultPrompt, phoneDevices, unsupportedPlatforms } from '@/lib/iphone'
import { accountLabel } from '@/lib/format'
import { platforms } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { type PhoneSessionInput, phoneDurationSchema, phoneSessionSchema } from '@/schemas/iphone'

interface DeviceFieldProps {
  device: PhoneDevice
  onChange: (device: PhoneDevice) => void
}

const DeviceField = ({ device, onChange }: DeviceFieldProps): ReactNode => {
  const titleId = useId()
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <FieldTitle id={titleId}>Celular</FieldTitle>
      <ToggleGroup
        aria-labelledby={titleId}
        spacing={0}
        value={[device]}
        onValueChange={([next]) => next && onChange(next as PhoneDevice)}
        className="rounded-lg bg-muted p-[3px]"
      >
        {Object.entries(phoneDevices).map(([value, label]) => (
          <ToggleGroupItem
            key={value}
            value={value}
            size="sm"
            className="rounded-md! px-3! text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </FieldSet>
  )
}

/** As contas de uma rede sem suporte no celular escolhido aparecem com o motivo e não podem ser marcadas. */
const accountsFor = (device: PhoneDevice, accounts: PhoneAccount[]): PhoneAccount[] =>
  accounts.map((account) => unsupportedPlatforms[device].includes(account.platform) && !account.reason
    ? { ...account, reason: `${platforms[account.platform].name} indisponível no ${phoneDevices[device]}` }
    : account)

interface AccountsFieldProps {
  control: Control<PhoneSessionInput>
  accounts: PhoneAccount[]
}

/** A fila roda na ordem em que as contas foram marcadas. */
const AccountsField = ({ control, accounts }: AccountsFieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'ids' })
  const titleId = useId()
  const selected = field.value
  const eligible = accounts.filter(({ reason }) => !reason)
  const allSelected = selected.length > 0 && selected.length === eligible.length
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldTitle id={titleId}>Contas ({selected.length})</FieldTitle>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={eligible.length === 0}
          onClick={() => field.onChange(allSelected ? [] : eligible.map(({ id }) => id))}
        >
          {allSelected ? 'Limpar seleção' : 'Selecionar todas'}
        </Button>
      </div>
      <div className="max-h-56 divide-y overflow-y-auto rounded-lg border">
        {accounts.map(({ id, platform, handle, reason, today }) => (
          <label key={id} className={cn('flex min-h-11 items-center gap-3 px-3 py-2 has-data-checked:bg-accent', reason ? 'text-muted-foreground' : 'cursor-pointer hover:bg-muted/50')}>
            <Checkbox
              disabled={reason !== ''}
              checked={selected.includes(id)}
              onCheckedChange={(checked) => field.onChange(checked ? [...selected, id] : selected.filter((other) => other !== id))}
            />
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <span className="font-medium wrap-anywhere">{accountLabel({ platform, handle })}</span>
              <span className="text-xs text-muted-foreground empty:hidden">{reason || (today > 0 && '1 sessão hoje')}</span>
            </span>
          </label>
        ))}
      </div>
      <FieldError errors={[fieldState.error]} />
    </FieldSet>
  )
}

const submitLabel = (count: number): string =>
  count === 0 ? 'Selecione as contas' : count === 1 ? 'Iniciar 1 sessão' : `Iniciar ${count} sessões`

const navigationTime = (count: number, values: Pick<PhoneSessionInput, 'minutes' | 'maxMinutes'>): string => {
  const duration = phoneDurationSchema.safeParse(values)
  if (!duration.success) return ''
  const { minutes, maxMinutes = minutes } = duration.data
  const from = count * minutes
  const to = count * maxMinutes
  return from === to ? `${from} min de navegação` : `${from} a ${to} min de navegação`
}

type Connection = 'checking' | 'ready' | 'unavailable'

const connectionLabels: Record<Connection, string> = {
  checking: 'Verificando Codex CLI e celular…',
  ready: 'Codex CLI e celular prontos',
  unavailable: 'Conexão indisponível',
}

interface PhoneSessionFormProps {
  accounts: PhoneAccount[]
  device: PhoneDevice
  onDeviceChange: (device: PhoneDevice) => void
  connection: Connection
  onStarted: () => void
}

const PhoneSessionForm = ({ accounts, device, onDeviceChange, connection, onStarted }: PhoneSessionFormProps): ReactNode => {
  const { batch, busy, error, send } = usePhoneQueue()
  const form = useActionForm({
    schema: phoneSessionSchema,
    defaultValues: {
      device,
      ids: [],
      minutes: batch?.minutes ?? 10,
      maxMinutes: batch ? batch.maxMinutes ?? '' : 15,
      prompt: batch?.prompt ?? defaultPrompt,
    },
    action: (values) => send({ action: 'start', ...values }),
    onSuccess: onStarted,
  })
  const [ids, minutes, maxMinutes] = useWatch({ control: form.control, name: ['ids', 'minutes', 'maxMinutes'] })
  const { field: deviceField } = useController({ control: form.control, name: 'device' })
  const { field: idsField } = useController({ control: form.control, name: 'ids' })
  const count = ids.length
  const changeDevice = (next: PhoneDevice): void => {
    const allowed = new Set(accountsFor(next, accounts).filter(({ reason }) => !reason).map(({ id }) => id))
    deviceField.onChange(next)
    idsField.onChange(ids.filter((id) => allowed.has(id)))
    onDeviceChange(next)
  }
  return (
    <DialogForm
      form={form}
      disabled={connection !== 'ready' || count === 0 || busy}
      submitLabel={submitLabel(count)}
    >
      <DeviceField device={device} onChange={changeDevice} />
      <AccountsField control={form.control} accounts={accountsFor(device, accounts)} />
      <MinutesField control={form.control} />
      <TextareaField control={form.control} name="prompt" label="Prompt de conteúdo" className="min-h-28" />
      <FieldDescription>O Codex recebe leituras e capturas dos apps selecionados. Comentários exigem sua aprovação em até 45 segundos.</FieldDescription>
      <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <span role="status">{connectionLabels[connection]}</span>
        <span className="tabular-nums">{navigationTime(count, { minutes, maxMinutes })}</span>
      </div>
      {connection === 'unavailable' && <FieldError>{error}</FieldError>}
    </DialogForm>
  )
}

interface StartPhoneSessionProps {
  accounts: PhoneAccount[]
}

/** O painel e o celular ficam no mesmo computador, e só o Mac controla um iPhone. */
const defaultDevice = (): PhoneDevice => /Windows NT|X11/.test(navigator.userAgent) ? 'android' : 'iphone'

export const StartPhoneSession = ({ accounts }: StartPhoneSessionProps): ReactNode => {
  const { active, batch, busy, check } = usePhoneQueue()
  const [chosen, setChosen] = useState<PhoneDevice | null>(null)
  const device = chosen ?? batch?.device ?? defaultDevice()
  const latestCheck = useRef(0)
  const [open, setOpen] = useState(false)
  const [connection, setConnection] = useState<Connection>('checking')

  const verify = async (next: PhoneDevice): Promise<void> => {
    // Trocar de celular no meio de uma verificação descarta a resposta da anterior.
    const current = ++latestCheck.current
    setChosen(next)
    setConnection('checking')
    const { ok } = await check(next)
    if (current === latestCheck.current) setConnection(ok ? 'ready' : 'unavailable')
  }

  const toggle = (next: boolean): void => {
    setOpen(next)
    if (next) void verify(device)
  }

  return (
    <Dialog open={open && !active} onOpenChange={toggle}>
      <DialogTrigger render={<Button disabled={busy || active} />}>
        <SmartphoneIcon data-icon="inline-start" />{active && batch ? `${phoneDevices[batch.device]} em uso` : 'Iniciar sessão'}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Sessão no celular</DialogTitle></DialogHeader>
        <PhoneSessionForm
          accounts={accounts}
          device={device}
          onDeviceChange={(next) => void verify(next)}
          connection={connection}
          onStarted={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
