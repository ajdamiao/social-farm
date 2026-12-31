import { describe, expect, it } from 'vitest'
import {
  clashingTimes, describeDays, describeReason, describeWhen, joinList, longestRun, nextOccurrences, occurrencesBetween, sortDays,
  runsAt, startOfWeek, staysOut,
} from '@/lib/schedule'

// Quarta, 30 de dezembro de 2026.
const at = (day: number, hour = 0, minute = 0): Date => new Date(2026, 11, day, hour, minute)
const stamps = (dates: Date[]): string[] =>
  dates.map((date) => `${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`)
const weekdays = [1, 2, 3, 4, 5]

describe('dias da semana', () => {
  it('descreve os conjuntos comuns pelo nome e os demais por extenso, na ordem da semana', () => {
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe('Todos os dias')
    expect(describeDays([5, 4, 3, 2, 1])).toBe('De segunda a sexta')
    expect(describeDays([0, 6])).toBe('Sábado e domingo')
    expect(describeDays([5, 1, 3])).toBe('Segunda, quarta e sexta')
    expect(describeDays([0, 2])).toBe('Terça e domingo')
    expect(describeDays([4])).toBe('Quinta')
  })

  it('ordena começando na segunda e junta listas com "e"', () => {
    expect(sortDays([0, 6, 1])).toEqual([1, 6, 0])
    expect(joinList([])).toBe('')
    expect(joinList(['09:00'])).toBe('09:00')
    expect(joinList(['09:00', '15:00'])).toBe('09:00 e 15:00')
    expect(joinList(['09:00', '15:00', '20:00'])).toBe('09:00, 15:00 e 20:00')
  })
})

describe('horários marcados', () => {
  it('lista só os dias escolhidos, em ordem, mesmo com os horários fora de ordem', () => {
    const found = occurrencesBetween({ days: weekdays, times: ['15:00', '09:00'] }, at(30, 8), at(31, 23))
    expect(stamps(found)).toEqual(['30 09:00', '30 15:00', '31 09:00', '31 15:00'])
  })

  it('deixa de fora o instante inicial e inclui o final', () => {
    const timing = { days: [3], times: ['09:00', '15:00'] }
    expect(stamps(occurrencesBetween(timing, at(30, 9), at(30, 15)))).toEqual(['30 15:00'])
    expect(occurrencesBetween(timing, at(30, 15), at(30, 23))).toEqual([])
    expect(occurrencesBetween(timing, at(30, 15), at(30, 9))).toEqual([])
  })

  it('pula os dias que não foram marcados e atravessa a virada do ano', () => {
    // Sábado 2 e domingo 3 de janeiro.
    const found = occurrencesBetween({ days: [6, 0], times: ['11:00'] }, at(30), new Date(2027, 0, 4))
    expect(found.map((date) => [date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()])).toEqual([[2027, 0, 2, 11], [2027, 0, 3, 11]])
  })

  it('acha as próximas execuções a partir de agora', () => {
    const timing = { days: weekdays, times: ['09:00', '15:00'] }
    expect(stamps(nextOccurrences(timing, at(30, 13), 3))).toEqual(['30 15:00', '31 09:00', '31 15:00'])
    expect(nextOccurrences(timing, at(30, 13), 0)).toEqual([])
    expect(nextOccurrences({ days: [], times: ['09:00'] }, at(30), 3)).toEqual([])
    expect(nextOccurrences({ days: weekdays, times: [] }, at(30), 3)).toEqual([])
  })

  it('acha a execução semanal mesmo logo depois de ela acontecer', () => {
    const [next] = nextOccurrences({ days: [3], times: ['09:00'] }, at(30, 9, 1), 1)
    expect(next).toEqual(new Date(2027, 0, 6, 9))
  })

  it('diz o dia pela distância de hoje', () => {
    const now = at(30, 13)
    expect(describeWhen(at(30, 15), now)).toBe('Hoje, 15:00')
    expect(describeWhen(at(31, 9), now)).toBe('Amanhã, 09:00')
    expect(describeWhen(at(29, 20), now)).toBe('Ontem, 20:00')
    expect(describeWhen(at(28, 12, 30), now)).toBe('Seg, 12:30')
    expect(describeWhen(new Date(2027, 0, 2, 11), now)).toBe('Sáb, 11:00')
  })

  it('começa a semana na segunda, inclusive quando hoje é domingo', () => {
    expect(startOfWeek(at(30, 13))).toEqual(at(28))
    expect(startOfWeek(at(28))).toEqual(at(28))
    expect(startOfWeek(new Date(2027, 0, 3, 23, 59))).toEqual(at(28))
  })
})

describe('horários que se encostam', () => {
  const other = { days: [0, 1, 2, 3, 4, 5, 6], times: ['12:30', '20:00'], span: 30 }

  it('aponta o horário que começa durante outro agendamento ou que ainda roda quando o outro começa', () => {
    expect(clashingTimes({ days: weekdays, times: ['09:00', '15:00', '20:00'], span: 30 }, [other])).toEqual(['20:00'])
    expect(clashingTimes({ days: weekdays, times: ['12:45'], span: 10 }, [other])).toEqual(['12:45'])
    expect(clashingTimes({ days: weekdays, times: ['12:10'], span: 30 }, [other])).toEqual(['12:10'])
  })

  it('não aponta horários que só se tocam nem dias diferentes', () => {
    expect(clashingTimes({ days: weekdays, times: ['12:00', '13:00'], span: 30 }, [other])).toEqual([])
    expect(clashingTimes({ days: [6], times: ['20:00'], span: 30 }, [{ ...other, days: [0] }])).toEqual([])
    expect(clashingTimes({ days: weekdays, times: ['20:00'], span: 30 }, [])).toEqual([])
  })

  it('trata o mesmo horário como conflito mesmo sem perfis para rodar', () => {
    expect(clashingTimes({ days: [1], times: ['20:00'], span: 0 }, [{ ...other, span: 0 }])).toEqual(['20:00'])
  })

  it('calcula a duração pelo máximo, ou pelo tempo fixo', () => {
    expect(longestRun(3, 10, 15)).toBe(45)
    expect(longestRun(2, 10, null)).toBe(20)
    expect(longestRun(0, 10, 15)).toBe(0)
  })
})

describe('perfis que ficam de fora', () => {
  it('trata o limite diário como passageiro e os outros motivos como permanentes', () => {
    expect(['', 'Limite diário', 'Já aquecida', 'Pausada', 'Aviso recente', 'Sem aparelho'].map(staysOut))
      .toEqual([false, false, true, true, true, true])
    expect(describeReason('')).toBe('')
    expect(describeReason('Limite diário')).toBe('Já fez 2 sessões hoje')
    expect(describeReason('Já aquecida')).toBe('Já aquecida · fica de fora')
  })

  it('tira das execuções de hoje quem bateu o limite e devolve a partir de amanhã', () => {
    const now = new Date(2026, 11, 30, 13)
    const today = new Date(2026, 11, 30, 20)
    const midnight = new Date(2026, 11, 31, 0, 0)
    const nextWeek = new Date(2027, 0, 6, 9)
    expect([today, midnight, nextWeek].map((at) => runsAt('Limite diário', at, now))).toEqual([false, true, true])
    expect([today, midnight, nextWeek].map((at) => runsAt('', at, now))).toEqual([true, true, true])
    expect(['Já aquecida', 'Pausada', 'Aviso recente', 'Sem aparelho'].flatMap((reason) => [today, nextWeek].map((at) => runsAt(reason, at, now))))
      .toEqual(Array(8).fill(false))
  })
})
