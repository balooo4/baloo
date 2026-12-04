import { APIError, type CollectionConfig } from 'payload'

import { adminOnly, hideFromBarber, isAdminUser } from '../access'
import { timeRangeFields } from '../fields/timeRange'
import {
  acquireBarberLock,
  extractRelationshipId,
  findBarberConflicts,
} from '../lib/booking'
import { syncClientStats, upsertClientByPhone } from '../lib/clients'
import { isValidPhone, normalizePhone } from '../lib/phone'
import {
  extractAppointmentServiceIds,
  resolveServicesTotals,
} from '../lib/pricing'
import {
  type AppointmentTelegramStatus,
  notifyBarberNewAppointment,
  syncBarberAppointmentTelegramMessage,
} from '../lib/telegram'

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
    defaultColumns: ['clientName', 'barber', 'services', 'price', 'startTime', 'status'],
    group: { uk: 'Клієнти та записи', en: 'CRM & Bookings' },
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

        if (typeof data.clientPhone === 'string' && data.clientPhone.trim()) {
          data.clientPhone = normalizePhone(data.clientPhone)
        }

        const serviceIds = extractAppointmentServiceIds({
          services: data.services ?? originalDoc?.services,
          service: data.service ?? originalDoc?.service,
        })

        if (serviceIds.length > 0) {
          if (!Array.isArray(data.services) || data.services.length === 0) {
            data.services = serviceIds
          }
          data.service = serviceIds[0]
        }

        const startRaw = data.startTime ?? originalDoc?.startTime
        if (serviceIds.length === 0 || !startRaw) return data

        const startDate = new Date(startRaw)
        if (Number.isNaN(startDate.getTime())) return data

        try {
          const barberId = extractRelationshipId(data.barber ?? originalDoc?.barber)
          const [servicesRes, barberDoc] = await Promise.all([
            req.payload.find({
              collection: 'services',
              where: { id: { in: serviceIds } },
              limit: serviceIds.length,
              depth: 0,
              overrideAccess: true,
              req,
            }),
            barberId
              ? req.payload.findByID({
                  collection: 'barbers',
                  id: barberId,
                  depth: 0,
                  overrideAccess: true,
                  req,
                })
              : Promise.resolve(null),
          ])
          const svcMap = new Map(servicesRes.docs.map((s) => [s.id, s]))
          const selected = serviceIds
            .map((id) => svcMap.get(id))
            .filter((s): s is NonNullable<typeof s> => Boolean(s))
          const { totalDuration } = resolveServicesTotals(selected, barberDoc)
          if (totalDuration > 0) {
            data.endTime = new Date(startDate.getTime() + totalDuration * 60_000).toISOString()
          }
        } catch {
          // Invalid/missing service will be handled cleanly in beforeChange.
        }

        return data
      },
    ],
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        if (req.context?.skipAppointmentValidation) {
          return data
        }
        const serviceIds = extractAppointmentServiceIds({
          services: data.services ?? originalDoc?.services,
          service: data.service ?? originalDoc?.service,
        })
        const barberId = extractRelationshipId(data.barber ?? originalDoc?.barber)
        const startRaw = data.startTime ?? originalDoc?.startTime
        const status = (data.status ?? originalDoc?.status ?? 'pending') as string

        if (serviceIds.length === 0 || !barberId || !startRaw) {
          throw new APIError('Необхідно вказати хоча б одну послугу, барбера та час початку.', 400)
        }

        const startDate = new Date(startRaw)
        if (Number.isNaN(startDate.getTime())) {
          throw new APIError('Некоректний формат часу початку.', 400)
        }

        const [servicesRes, barber] = await Promise.all([
          req.payload.find({
            collection: 'services',
            where: { id: { in: serviceIds } },
            limit: serviceIds.length,
            depth: 0,
            overrideAccess: true,
            req,
          }),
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

        const svcMap = new Map(servicesRes.docs.map((s) => [s.id, s]))
        const selectedServices = serviceIds
          .map((id) => svcMap.get(id))
          .filter((s): s is NonNullable<typeof s> => Boolean(s))

        if (
          selectedServices.length !== serviceIds.length ||
          selectedServices.some((s) => !s.isActive)
        ) {
          throw new APIError('Одна або декілька обраних послуг недоступні.', 400)
        }

        if (!barber || !barber.isActive) {
          throw new APIError('Обраний барбер недоступний.', 400)
        }

        for (const svc of selectedServices) {
          const assignedBarberIds = (svc.barbers ?? [])
            .map((b) => extractRelationshipId(b))
            .filter((id): id is number => id !== null)
          if (!assignedBarberIds.includes(barberId)) {
            throw new APIError(`Обраний барбер не надає послугу "${svc.title}".`, 400)
          }
        }

        const { totalDuration, totalPrice } = resolveServicesTotals(selectedServices, barber)
        const endDate = new Date(startDate.getTime() + totalDuration * 60_000)
        const startTimeIso = startDate.toISOString()
        const endTimeIso = endDate.toISOString()

        data.services = serviceIds
        data.service = serviceIds[0]
        data.startTime = startTimeIso
        data.endTime = endTimeIso

        // Snapshot total price at booking time (or when services/barber change) unless explicitly overridden by admin.
        const isUpdate = Boolean(originalDoc?.id)
        if (!isUpdate) {
          if (typeof data.price !== 'number' || !isAdminUser(req.user)) {
            data.price = totalPrice
          }
        } else {
          const prevServiceIds = extractAppointmentServiceIds({
            services: originalDoc?.services,
            service: originalDoc?.service,
          })
          const servicesChanged =
            prevServiceIds.length !== serviceIds.length ||
            prevServiceIds.some((id, idx) => id !== serviceIds[idx])
          const barberChanged = extractRelationshipId(originalDoc?.barber) !== barberId

          if ((servicesChanged || barberChanged) && (typeof data.price !== 'number' || !isAdminUser(req.user))) {
            data.price = totalPrice
          } else if (!isAdminUser(req.user)) {
            data.price = typeof originalDoc?.price === 'number' ? originalDoc.price : totalPrice
          }
        }

        // Auto-link / upsert Client CRM record by normalized phone
        const resolvedName = (data.clientName ?? originalDoc?.clientName ?? '') as string
        const resolvedPhone = (data.clientPhone ?? originalDoc?.clientPhone ?? '') as string
        if (resolvedPhone) {
          data.clientPhone = normalizePhone(resolvedPhone)
        }
        const existingClientId = extractRelationshipId(data.client ?? originalDoc?.client)
        const phoneChanged =
          isUpdate &&
          typeof data.clientPhone === 'string' &&
          normalizePhone(String(originalDoc?.clientPhone ?? '')) !== data.clientPhone

        if ((!existingClientId || phoneChanged) && resolvedPhone && resolvedName) {
          const client = await upsertClientByPhone(req.payload, {
            name: resolvedName,
            phone: resolvedPhone,
            req,
          })
          data.client = client.id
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
              bufferMinutes: barber.bufferMinutes ?? 0,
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
      async ({ doc, previousDoc, operation, req }) => {
        const clientId = extractRelationshipId(doc.client)
        const prevClientId = extractRelationshipId(previousDoc?.client)

        if (!req.context?.skipClientSync) {
          if (clientId) {
            await syncClientStats(req.payload, clientId, req).catch((err) => {
              req.payload.logger.warn({ err, msg: 'Failed to sync client stats' })
            })
          }
          if (prevClientId && prevClientId !== clientId) {
            await syncClientStats(req.payload, prevClientId, req).catch(() => {})
          }
        }

        if (operation === 'create' && doc.status === 'pending') {
          const barberId = extractRelationshipId(doc.barber)
          const serviceIds = extractAppointmentServiceIds({
            services: doc.services,
            service: doc.service,
          })
          if (!barberId || serviceIds.length === 0) return doc

          try {
            const [barber, servicesRes] = await Promise.all([
              req.payload.findByID({
                collection: 'barbers',
                id: barberId,
                depth: 0,
                overrideAccess: true,
                req,
              }),
              req.payload.find({
                collection: 'services',
                where: { id: { in: serviceIds } },
                limit: serviceIds.length,
                depth: 0,
                overrideAccess: true,
                req,
              }),
            ])

            const svcMap = new Map(servicesRes.docs.map((s) => [s.id, s]))
            const serviceTitles = serviceIds
              .map((id) => svcMap.get(id)?.title)
              .filter((t): t is string => Boolean(t))

            if (barber?.telegramChatId && serviceTitles.length > 0) {
              const sent = await notifyBarberNewAppointment({
                appointmentId: doc.id,
                telegramChatId: barber.telegramChatId,
                serviceTitles,
                servicePrice: typeof doc.price === 'number' ? doc.price : 0,
                startTimeIso: doc.startTime,
                endTimeIso: doc.endTime,
                clientName: doc.clientName,
                clientPhone: doc.clientPhone,
                clientTelegram: doc.clientTelegram,
              })

              if (sent) {
                await req.payload
                  .update({
                    collection: 'appointments',
                    id: doc.id,
                    overrideAccess: true,
                    req,
                    context: {
                      ...(req.context ?? {}),
                      skipAppointmentValidation: true,
                      skipClientSync: true,
                      skipTelegramSync: true,
                    },
                    data: {
                      telegramBarberChatId: sent.chatId,
                      telegramBarberMessageId: sent.messageId,
                    },
                  })
                  .catch((err) => {
                    req.payload.logger.warn({
                      err,
                      msg: 'Failed to store Telegram barber message metadata',
                    })
                  })
              }
            }
          } catch (err) {
            req.payload.logger.warn({ err, msg: 'Failed to dispatch Telegram booking notification' })
          }

          return doc
        }

        if (
          operation === 'update' &&
          doc.status !== previousDoc?.status &&
          !req.context?.skipTelegramSync &&
          doc.telegramBarberChatId &&
          typeof doc.telegramBarberMessageId === 'number'
        ) {
          try {
            const serviceIds = extractAppointmentServiceIds({
              services: doc.services,
              service: doc.service,
            })
            let serviceTitles: string[] = []
            if (serviceIds.length > 0) {
              const servicesRes = await req.payload.find({
                collection: 'services',
                where: { id: { in: serviceIds } },
                limit: serviceIds.length,
                depth: 0,
                overrideAccess: true,
                req,
              })
              const svcMap = new Map(servicesRes.docs.map((s) => [s.id, s]))
              serviceTitles = serviceIds
                .map((id) => svcMap.get(id)?.title)
                .filter((t): t is string => Boolean(t))
            }

            await syncBarberAppointmentTelegramMessage({
              appointmentId: doc.id,
              telegramChatId: doc.telegramBarberChatId,
              telegramMessageId: doc.telegramBarberMessageId,
              serviceTitles,
              servicePrice: typeof doc.price === 'number' ? doc.price : 0,
              startTimeIso: doc.startTime,
              endTimeIso: doc.endTime,
              clientName: doc.clientName,
              clientPhone: doc.clientPhone,
              clientTelegram: doc.clientTelegram,
              status: doc.status as AppointmentTelegramStatus,
            })
          } catch (err) {
            req.payload.logger.warn({ err, msg: 'Failed to sync appointment status to Telegram' })
          }
        }

        return doc
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        const clientId = extractRelationshipId(doc.client)
        if (clientId) {
          await syncClientStats(req.payload, clientId, req).catch(() => {})
        }
      },
    ],
  },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'services',
          type: 'relationship',
          relationTo: 'services',
          hasMany: true,
          label: { uk: 'Послуги', en: 'Services' },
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
      name: 'service',
      type: 'relationship',
      relationTo: 'services',
      label: { uk: 'Основна послуга (архів)', en: 'Primary service (legacy)' },
      admin: { hidden: true },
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
              uk: 'Розраховується автоматично за сумою тривалості послуг.',
              en: 'Calculated automatically from total service duration.',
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
            typeof value === 'string' && isValidPhone(value)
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
      name: 'client',
      type: 'relationship',
      relationTo: 'clients',
      label: { uk: 'Клієнт', en: 'Client' },
      index: true,
      admin: { position: 'sidebar' },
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
    {
      name: 'reminderSent',
      type: 'checkbox',
      defaultValue: false,
      admin: { hidden: true },
    },
    {
      name: 'telegramBarberChatId',
      type: 'text',
      admin: { hidden: true, readOnly: true },
    },
    {
      name: 'telegramBarberMessageId',
      type: 'number',
      admin: { hidden: true, readOnly: true },
    },
  ],
}
