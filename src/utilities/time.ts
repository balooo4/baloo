/** "HH:mm", 24h clock, e.g. "09:30", "20:00". */
export const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/

export const validateTime = (value: unknown): true | string => {
  if (value === null || value === undefined || value === '') return true
  return typeof value === 'string' && TIME_REGEX.test(value)
    ? true
    : 'Формат часу: ГГ:ХХ (наприклад, 10:00)'
}

export const timeToMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

/** 0 = Sunday … 6 = Saturday (matches JS `Date#getDay()`). */
export const DAYS_OF_WEEK_UK = [
  'Неділя',
  'Понеділок',
  'Вівторок',
  'Середа',
  'Четвер',
  "П'ятниця",
  'Субота',
] as const
