import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'

import { adminOnly, authenticated } from '../access'
import { isValidDateString } from '../lib/availability'
import { extractRelationshipId } from '../lib/booking'
import { timeToMinutes, validateTime } from '../utilities/time'

export const WorkSchedules: CollectionConfig = {
  slug: 'work-schedules',
  labels: {
    singular: { uk: 'Зміна', en: 'Work shift' },
    plural: { uk: 'Графік змін', en: 'Work schedules' },
  },
  admin: {
    useAsTitle: 'displayTitle',
    defaultColumns: ['displayTitle', 'barber', 'date', 'isWorking', 'startTime', 'endTime', 'note'],
    group: { uk: 'Барбершоп', en: 'Barbershop' },
    hidden: true,
  },
  access: {
    read: authenticated,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'displayTitle',
      type: 'text',
      admin: {
        hidden: true,
      },
    },
    {
      name: 'barber',
      type: 'relationship',
      relationTo: 'barbers',
      label: { uk: 'Барбер', en: 'Barber' },
      required: true,
      index: true,
    },
    {
      name: 'date',
      type: 'text',
      label: { uk: 'Дата', en: 'Date' },
      required: true,
      index: true,
      validate: (value: unknown) => {
        if (typeof value !== 'string' || !isValidDateString(value.trim())) {
          return 'Дата має бути у форматі YYYY-MM-DD'
        }
        return true
      },
    },
    {
      name: 'dayType',
      type: 'select',
      label: { uk: 'Тип дня', en: 'Day type' },
      required: true,
      defaultValue: 'working',
      options: [
        { value: 'working', label: { uk: 'Робочий день', en: 'Working day' } },
        { value: 'day_off', label: { uk: 'Вихідний', en: 'Day off' } },
        { value: 'sick_leave', label: { uk: 'Лікарняний', en: 'Sick leave' } },
        { value: 'vacation', label: { uk: 'Відпустка', en: 'Vacation' } },
      ],
    },
    {
      name: 'isWorking',
      type: 'checkbox',
      label: { uk: 'Робочий день', en: 'Working day' },
      defaultValue: true,
    },
    {
      name: 'startTime',
      type: 'text',
      label: { uk: 'Початок зміни', en: 'Shift start' },
      validate: (value: unknown, { data }: { data?: Record<string, unknown> }) => {
        if (data?.isWorking === false) return true
        if (!value) return 'Вкажіть час початку зміни'
        return validateTime(value)
      },
      admin: { placeholder: '10:00' },
    },
    {
      name: 'endTime',
      type: 'text',
      label: { uk: 'Кінець зміни', en: 'Shift end' },
      validate: (value: unknown, { data }: { data?: Record<string, unknown> }) => {
        if (data?.isWorking === false) return true
        if (!value) return 'Вкажіть час кінця зміни'
        return validateTime(value)
      },
      admin: { placeholder: '20:00' },
    },
    {
      name: 'note',
      type: 'text',
      label: { uk: 'Примітка', en: 'Note' },
      admin: { placeholder: 'Відпустка, Скорочений день тощо' },
    },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (!data) return data
        if (typeof data.date === 'string') {
          data.date = data.date.trim()
        }
        if (typeof data.startTime === 'string') {
          data.startTime = data.startTime.trim()
        }
        if (typeof data.endTime === 'string') {
          data.endTime = data.endTime.trim()
        }
        if (typeof data.note === 'string') {
          data.note = data.note.trim()
        }
        if (typeof data.dayType === 'string') {
          data.isWorking = data.dayType === 'working'
        } else if (typeof data.isWorking === 'boolean') {
          data.dayType = data.isWorking ? 'working' : 'day_off'
        }
        return data
      },
    ],
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        const barberId = extractRelationshipId(data.barber ?? originalDoc?.barber)
        const date = (data.date ?? originalDoc?.date) as string | undefined
        const resolvedDayType = (data.dayType ??
          originalDoc?.dayType ??
          ((data.isWorking ?? originalDoc?.isWorking ?? true) ? 'working' : 'day_off')) as
          | 'working'
          | 'day_off'
          | 'sick_leave'
          | 'vacation'
        const isWorking = resolvedDayType === 'working'
        data.dayType = resolvedDayType
        data.isWorking = isWorking
        const startTime = (data.startTime ?? originalDoc?.startTime) as string | undefined
        const endTime = (data.endTime ?? originalDoc?.endTime) as string | undefined

        if (!barberId || !date || !isValidDateString(date)) {
          throw new APIError('Вкажіть коректного барбера та дату (YYYY-MM-DD).', 400)
        }

        if (isWorking) {
          if (!startTime || !endTime) {
            throw new APIError('Для робочого дня вкажіть час початку та кінця зміни.', 400)
          }
          if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
            throw new APIError('Час кінця зміни має бути пізніше за час початку.', 400)
          }
        }

        // Enforce uniqueness for (barber, date)
        const existing = await req.payload.find({
          collection: 'work-schedules',
          where: {
            and: [
              { barber: { equals: barberId } },
              { date: { equals: date } },
              ...(originalDoc?.id ? [{ id: { not_equals: originalDoc.id } }] : []),
            ],
          },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        })

        if (existing.docs.length > 0) {
          throw new APIError(`Для цього барбера вже існує запис графіка на ${date}.`, 409)
        }

        const dayTypeLabels: Record<string, string> = {
          day_off: 'Вихідний',
          sick_leave: 'Лікарняний',
          vacation: 'Відпустка',
        }
        data.displayTitle = isWorking
          ? `${date} — ${startTime}–${endTime}`
          : `${date} — ${dayTypeLabels[resolvedDayType] ?? 'Вихідний'}`

        return data
      },
    ],
  },
}
