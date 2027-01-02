import { type ReactNode, useId } from 'react'
import { type Control, type FieldPath, type FieldValues, useController } from 'react-hook-form'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

interface SelectFieldProps<Values extends FieldValues> {
  control: Control<Values>
  name: FieldPath<Values>
  label: string
  options: { value: number | string; label: string }[]
}

/** Lista em que se escolhe uma opção, como um cadastro pelo número dele. */
export const SelectField = <Values extends FieldValues>({ control, name, label, options }: SelectFieldProps<Values>): ReactNode => {
  const id = useId()
  const { field, fieldState } = useController({ control, name })
  return (
    <Field data-invalid={fieldState.invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select items={options} value={field.value ?? null} onValueChange={field.onChange}>
        <SelectTrigger id={id} aria-invalid={fieldState.invalid} className="w-full"><SelectValue placeholder="Escolher" /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectGroup>
        </SelectContent>
      </Select>
      <FieldError errors={[fieldState.error]} />
    </Field>
  )
}
