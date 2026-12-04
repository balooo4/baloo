import { APIError, type CollectionConfig } from 'payload'

import { adminOnly, hideFromBarber, isAdminUser } from '../access'
import { timeRangeFields } from '../fields/timeRange'
import {
  acquireBarberLock,
  extractRelationshipId,
  findBarberConflicts,
} from '../lib/booking'
import { resolveServicePrice } from '../lib/pricing'
import { notifyBarberNewAppointment } from '../lib/telegram'

export const APPOINTMENT_STATUSES = [
  'pending',
  'confirmed',
  'completed',
  'no_show',
  'cancelled',
] as const

export const APPOINTMENT_COLORS = [
  'default',
  'peach',
  'amber',
  'mint',
  'sky',
  'indigo',
  'rose',
] as const

const [startTimeField, endTimeField] = timeRangeFields()

export const Appointments: CollectionConfig = {
  slug: 'appointments',
  labels: {
    singular: { uk: 'Запис', en: 'Appointment' },
    plural: { uk: 'Записи', en: 'Appointments' },
  },
  admin: {
    useAsTitle: 'clientName',
    defaultColumns: ['clientName', 'barber', 'service', 'price', 'startTime', 'status'],
    group: { uk: 'Записи', en: 'Bookings' },
    hidden: hideFromBarber,
  },
  // Appointments contain personal data — admin-only for Payload REST.
  // Public booking goes through POST /api/appointments.
  access: {
    read: adminOnly,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  // Composite index for "is this barber free in [start, end)?" lookups.
  indexes: [{ fields: ['barber', 'startTime'] }],
  hooks: {
    beforeValidate: [
      async ({ data, originalDoc, req }) => {
        if (!data) return data

        const serviceId = extractRelationshipId(data.service ?? originalDoc?.service)
        const startRaw = data.startTime ?? originalDoc?.startTime
        if (!serviceId || !startRaw) return data

        const startDate = new Date(startRaw)
        if (Number.isNaN(startDate.getTime())) return data

        try {
          const service = await req.payload.findByID({
            collection: 'services',
            id: serviceId,
            depth: 0,
            overrideAccess: true,
            req,
          })
          if (service && typeof service.durationMinutes === 'number') {
            data.endTime = new Date(
              startDate.getTime() + service.durationMinutes * 60_000,
            ).toISOString()
          }
        } catch {
          // Invalid/missing service will be handled cleanly in beforeChange.
        }

        return data
      },
    ],
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        const serviceId = extractRelationshipId(data.service ?? originalDoc?.service)
        const barberId = extractRelationshipId(data.barber ?? originalDoc?.barber)
        const startRaw = data.startTime ?? originalDoc?.startTime
        const status = (data.status ?? originalDoc?.status ?? 'pending') as string

        if (!serviceId || !barberId || !startRaw) {
          throw new APIError('Необхідно вказати послугу, барбера та час початку.', 400)
        }

        const startDate = new Date(startRaw)
        if (Number.isNaN(startDate.getTime())) {
          throw new APIError('Некоректний формат часу початку.', 400)
        }

        const [service, barber] = await Promise.all([
          req.payload
            .findByID({
              collection: 'services',
              id: serviceId,
              depth: 0,
              overrideAccess: true,
              req,
            })
            .catch(() => null),
          req.payload
            .findByID({
              collection: 'barbers',
              id: barberId,
              depth: 0,
              overrideAccess: true,
              req,
            })
            .catch(() => null),
        ])

        if (!service || !service.isActive) {
          throw new APIError('Обрана послуга недоступна.', 400)
        }

        if (!barber || !barber.isActive) {
          throw new APIError('Обраний барбер недоступний.', 400)
        }

        const assignedBarberIds = (service.barbers ?? [])
          .map((b) => extractRelationshipId(b))
          .filter((id): id is number => id !== null)

        if (!assignedBarberIds.includes(barberId)) {
          throw new APIError('Обраний барбер не надає цю послугу.', 400)
        }

        const endDate = new Date(startDate.getTime() + service.durationMinutes * 60_000)
        const startTimeIso = startDate.toISOString()
        const endTimeIso = endDate.toISOString()

        data.startTime = startTimeIso
        data.endTime = endTimeIso

        // Snapshot price at booking time (or when service/barber changes) unless explicitly overridden by admin.
        const resolvedPrice = resolveServicePrice(service, barber)
        const isUpdate = Boolean(originalDoc?.id)
        if (!isUpdate) {
          if (typeof data.price !== 'number' || !isAdminUser(req.user)) {
            data.price = resolvedPrice
          }
        } else {
          const serviceChanged = extractRelationshipId(originalDoc?.service) !== serviceId
          const barberChanged = extractRelationshipId(originalDoc?.barber) !== barberId
          if ((serviceChanged || barberChanged) && (typeof data.price !== 'number' || !isAdminUser(req.user))) {
            data.price = resolvedPrice
          } else if (!isAdminUser(req.user)) {
            data.price = typeof originalDoc?.price === 'number' ? originalDoc.price : resolvedPrice
          }
        }

        // Only active bookings (pending / confirmed) reserve a slot.
        if (status === 'pending' || status === 'confirmed') {
          await acquireBarberLock(req, barberId)

          const { hasAppointmentConflict, hasBlockedConflict } = await findBarberConflicts(
            req.payload,
            {
              barberId,
              startTimeIso,
              endTimeIso,
              excludeAppointmentId: originalDoc?.id,
              req,
            },
          )

          if (hasBlockedConflict) {
            throw new APIError('Обраний час заблокований у графіку барбера.', 409)
          }

          if (hasAppointmentConflict) {
            throw new APIError('Цей час уже зайнятий. Оберіть інший слот.', 409)
          }
        }

        return data
      },
    ],
    afterChange: [
      async ({ doc, operation, req }) => {
        if (operation !== 'create' || doc.status !== 'pending') return doc

        const barberId = extractRelationshipId(doc.barber)
        const serviceId = extractRelationshipId(doc.service)
        if (!barberId || !serviceId) return doc

        try {
          const [barber, service] = await Promise.all([
            req.payload.findByID({
              collection: 'barbers',
              id: barberId,
              depth: 0,
              overrideAccess: true,
              req,
            }),
            req.payload.findByID({
              collection: 'services',
              id: serviceId,
              depth: 0,
              overrideAccess: true,
              req,
            }),
          ])

          if (barber?.telegramChatId && service) {
            await notifyBarberNewAppointment({
              appointmentId: doc.id,
              telegramChatId: barber.telegramChatId,
              serviceTitle: service.title,
              servicePrice: typeof doc.price === 'number' ? doc.price : service.price,
              startTimeIso: doc.startTime,
              endTimeIso: doc.endTime,
              clientName: doc.clientName,
              clientPhone: doc.clientPhone,
              clientTelegram: doc.clientTelegram,
            })
          }
        } catch (err) {
          req.payload.logger.warn({ err, msg: 'Failed to dispatch Telegram booking notification' })
        }

        return doc
      },
    ],
  },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'service',
          type: 'relationship',
          relationTo: 'services',
          label: { uk: 'Послуга', en: 'Service' },
          required: true,
          admin: { width: '50%' },
        },
        {
          name: 'barber',
          type: 'relationship',
          relationTo: 'barbers',
          label: { uk: 'Барбер', en: 'Barber' },
          required: true,
          index: true,
          admin: { width: '50%' },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        startTimeField,
        {
          ...endTimeField,
          admin: {
            ...endTimeField.admin,
            readOnly: true,
            description: {
              uk: 'Розраховується автоматично за тривалістю послуги.',
              en: 'Calculated automatically from service duration.',
            },
          },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'clientName',
          type: 'text',
          label: { uk: "Ім'я клієнта", en: 'Client name' },
          required: true,
          admin: { width: '33%' },
        },
        {
          name: 'clientPhone',
          type: 'text',
          label: { uk: 'Телефон клієнта', en: 'Client phone' },
          required: true,
          validate: (value: unknown) =>
            typeof value === 'string' && /^\+?[\d\s()-]{9,20}$/.test(value)
              ? true
              : 'Невірний формат телефону (наприклад, +380 67 123 45 67)',
          admin: { width: '33%', placeholder: '+380 67 123 45 67' },
        },
        {
          name: 'clientTelegram',
          type: 'text',
          label: { uk: 'Telegram клієнта', en: 'Client Telegram' },
          admin: { width: '33%', placeholder: '@username' },
        },
      ],
    },
    {
      name: 'notes',
      type: 'textarea',
      label: { uk: 'Нотатка', en: 'Notes' },
      admin: {
        description: {
          uk: 'Внутрішній коментар для адміністратора або барбера.',
          en: 'Internal comment for admin or barber.',
        },
      },
    },
    {
      name: 'price',
      type: 'number',
      label: { uk: 'Ціна (грн)', en: 'Price (UAH)' },
      min: 0,
      admin: {
        position: 'sidebar',
        description: {
          uk: 'Фіксується автоматично за грейдом барбера на момент запису.',
          en: 'Snapshotted automatically from barber grade at booking time.',
        },
      },
    },
    {
      name: 'color',
      type: 'select',
      label: { uk: 'Колір запису', en: 'Color tag' },
      defaultValue: 'default',
      options: [
        { value: 'default', label: { uk: 'Стандартний', en: 'Default' } },
        { value: 'peach', label: { uk: 'Персиковий', en: 'Peach' } },
        { value: 'amber', label: { uk: 'Бурштиновий', en: 'Amber' } },
        { value: 'mint', label: { uk: 'Мʼятний', en: 'Mint' } },
        { value: 'sky', label: { uk: 'Небесний', en: 'Sky' } },
        { value: 'indigo', label: { uk: 'Індиго', en: 'Indigo' } },
        { value: 'rose', label: { uk: 'Рожевий', en: 'Rose' } },
      ],
      admin: { position: 'sidebar' },
    },
    {
      name: 'status',
      type: 'select',
      label: { uk: 'Статус', en: 'Status' },
      required: true,
      defaultValue: 'pending',
      index: true,
      options: [
        { value: 'pending', label: { uk: 'Очікує підтвердження', en: 'Pending' } },
        { value: 'confirmed', label: { uk: 'Підтверджено', en: 'Confirmed' } },
        { value: 'completed', label: { uk: 'Завершено', en: 'Completed' } },
        { value: 'no_show', label: { uk: "Не з'явився", en: 'No-show' } },
        { value: 'cancelled', label: { uk: 'Скасовано', en: 'Cancelled' } },
      ],
      admin: { position: 'sidebar' },
    },
  ],
}
