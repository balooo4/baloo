import type { CollectionConfig } from 'payload'

import { adminOnly, anyone, hideFromBarber } from '../access'
import { slugField } from '../fields/slug'
import { DAYS_OF_WEEK_UK, timeToMinutes, validateTime } from '../utilities/time'

type WorkingHoursRow = {
  dayOfWeek?: number | null
  isWorking?: boolean | null
  startTime?: string | null
  endTime?: string | null
}

const defaultWorkingHours: WorkingHoursRow[] = [1, 2, 3, 4, 5, 6, 0].map((dayOfWeek) => ({
  dayOfWeek,
  isWorking: dayOfWeek !== 0,
  startTime: '10:00',
  endTime: '20:00',
}))

const validateWorkingHours = (value: unknown): true | string => {
  if (!Array.isArray(value)) return true
  const rows = value as WorkingHoursRow[]
  const seen = new Set<number>()

  for (const row of rows) {
    if (typeof row.dayOfWeek !== 'number') continue
    if (seen.has(row.dayOfWeek)) {
      return `День "${DAYS_OF_WEEK_UK[row.dayOfWeek]}" вказано більше одного разу`
    }
    seen.add(row.dayOfWeek)

    if (row.isWorking) {
      if (!row.startTime || !row.endTime) {
        return `Вкажіть час початку та кінця для дня "${DAYS_OF_WEEK_UK[row.dayOfWeek]}"`
      }
      if (timeToMinutes(row.endTime) <= timeToMinutes(row.startTime)) {
        return `Час кінця має бути пізніше за час початку (${DAYS_OF_WEEK_UK[row.dayOfWeek]})`
      }
    }
  }
  return true
}

export const Barbers: CollectionConfig = {
  slug: 'barbers',
  labels: {
    singular: { uk: 'Барбер', en: 'Barber' },
    plural: { uk: 'Барбери', en: 'Barbers' },
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['photo', 'name', 'grade', 'isActive', 'telegramChatId', 'updatedAt'],
    group: { uk: 'Барбершоп', en: 'Barbershop' },
    hidden: hideFromBarber,
  },
  access: {
    read: anyone,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: { uk: "Ім'я", en: 'Name' },
      required: true,
    },
    slugField('name'),
    {
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
      label: { uk: 'Фото', en: 'Photo' },
      admin: {
        components: {
          Cell: '/components/admin/BarberPhotoCell#BarberPhotoCell',
        },
      },
    },
    {
      name: 'bio',
      type: 'textarea',
      label: { uk: 'Про барбера', en: 'Bio' },
    },
    {
      name: 'telegramChatId',
      type: 'text',
      label: { uk: 'Telegram Chat ID', en: 'Telegram chat ID' },
      unique: true,
      index: true,
      admin: {
        position: 'sidebar',
        description: {
          uk: 'Для сповіщень про нові записи через Telegram-бота.',
          en: 'Used by the Telegram bot to notify about new bookings.',
        },
      },
    },
    {
      name: 'grade',
      type: 'relationship',
      relationTo: 'barber-grades',
      label: { uk: 'Грейд майстра', en: 'Grade' },
      index: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'commissionPercent',
      type: 'number',
      label: { uk: 'Індивідуальний % від послуг', en: 'Custom commission %' },
      min: 0,
      max: 100,
      admin: {
        position: 'sidebar',
        description: {
          uk: "Необов'язково — якщо порожньо, береться стандартний % з налаштувань сайту.",
          en: 'Optional — falls back to the global default commission % when empty.',
        },
      },
    },
    {
      name: 'bufferMinutes',
      type: 'number',
      label: { uk: 'Перерва між записами (хв)', en: 'Post-appointment buffer (min)' },
      defaultValue: 0,
      min: 0,
      max: 30,
      admin: {
        position: 'sidebar',
        step: 5,
        description: {
          uk: 'Час на прибирання та відпочинок після кожного візиту (0 — без перерв).',
          en: 'Cleanup and rest time after each visit (0 = no buffer).',
        },
      },
    },
    {
      name: 'isActive',
      type: 'checkbox',
      label: { uk: 'Активний', en: 'Active' },
      defaultValue: true,
      index: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'workingHours',
      type: 'array',
      label: { uk: 'Графік роботи', en: 'Working hours' },
      labels: {
        singular: { uk: 'День', en: 'Day' },
        plural: { uk: 'Дні', en: 'Days' },
      },
      maxRows: 7,
      defaultValue: defaultWorkingHours,
      validate: validateWorkingHours,
      admin: {
        description: {
          uk: 'День тижня: 0 — неділя, 1 — понеділок … 6 — субота.',
          en: 'Day of week: 0 = Sunday, 1 = Monday … 6 = Saturday.',
        },
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'dayOfWeek',
              type: 'number',
              label: { uk: 'День тижня (0–6)', en: 'Day of week (0–6)' },
              required: true,
              min: 0,
              max: 6,
              admin: { width: '25%', step: 1 },
            },
            {
              name: 'isWorking',
              type: 'checkbox',
              label: { uk: 'Робочий день', en: 'Working day' },
              defaultValue: true,
              admin: { width: '25%' },
            },
            {
              name: 'startTime',
              type: 'text',
              label: { uk: 'Початок', en: 'Start' },
              defaultValue: '10:00',
              validate: validateTime,
              admin: { width: '25%', placeholder: '10:00' },
            },
            {
              name: 'endTime',
              type: 'text',
              label: { uk: 'Кінець', en: 'End' },
              defaultValue: '20:00',
              validate: validateTime,
              admin: { width: '25%', placeholder: '20:00' },
            },
          ],
        },
      ],
    },
  ],
}
