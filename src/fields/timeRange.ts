import type { DateField } from 'payload'

const toTime = (value: unknown): number | null => {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string' && value) {
    const t = new Date(value).getTime()
    return Number.isNaN(t) ? null : t
  }
  return null
}

const dateTimeAdmin: DateField['admin'] = {
  date: {
    pickerAppearance: 'dayAndTime',
    timeFormat: 'HH:mm',
    timeIntervals: 15,
    displayFormat: 'dd.MM.yyyy HH:mm',
  },
}

/** Indexed `startTime` + `endTime` pair with an "end after start" validation. */
export const timeRangeFields = (): [DateField, DateField] => [
  {
    name: 'startTime',
    type: 'date',
    label: { uk: 'Початок', en: 'Start time' },
    required: true,
    index: true,
    admin: { ...dateTimeAdmin, width: '50%' },
  },
  {
    name: 'endTime',
    type: 'date',
    label: { uk: 'Кінець', en: 'End time' },
    required: true,
    index: true,
    admin: { ...dateTimeAdmin, width: '50%' },
    validate: (value, { siblingData }) => {
      const end = toTime(value)
      const start = toTime((siblingData as { startTime?: unknown } | undefined)?.startTime)
      if (end === null) return 'Вкажіть час завершення'
      if (start !== null && end <= start) return 'Час завершення має бути пізніше за час початку'
      return true
    },
  },
]
