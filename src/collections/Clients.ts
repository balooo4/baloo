import type { CollectionConfig } from 'payload'

import { adminOnly, authenticated } from '../access'
import { isValidPhone, normalizePhone } from '../lib/phone'

export const Clients: CollectionConfig = {
  slug: 'clients',
  labels: {
    singular: { uk: 'Клієнт', en: 'Client' },
    plural: { uk: 'Клієнти', en: 'Clients' },
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'phone', 'visitsCount', 'noShowCount', 'lastVisitAt', 'quickActions'],
    group: { uk: 'Клієнти та записи', en: 'CRM & Bookings' },
  },
  access: {
    read: authenticated,
    create: authenticated,
    update: authenticated,
    delete: adminOnly,
  },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'name',
          type: 'text',
          label: { uk: "Ім'я", en: 'Name' },
          required: true,
          admin: { width: '50%' },
        },
        {
          name: 'phone',
          type: 'text',
          label: { uk: 'Телефон', en: 'Phone' },
          required: true,
          unique: true,
          index: true,
          hooks: {
            beforeValidate: [
              ({ value }) => (typeof value === 'string' ? normalizePhone(value) : value),
            ],
          },
          validate: (value: unknown) =>
            typeof value === 'string' && isValidPhone(value)
              ? true
              : 'Невірний формат телефону (наприклад, +380 67 123 45 67)',
          admin: {
            width: '50%',
            placeholder: '+380671234567',
            components: {
              Cell: '/components/admin/ClientPhoneCell#ClientPhoneCell',
            },
          },
        },
      ],
    },
    {
      name: 'notes',
      type: 'textarea',
      label: { uk: 'Нотатки про клієнта', en: 'Client notes' },
      admin: {
        description: {
          uk: 'Побажання щодо стрижки, кави, особливості — видно адміністратору та барберам.',
          en: 'Haircut preferences and notes visible to admins and barbers.',
        },
      },
    },
    {
      name: 'telegramChatId',
      type: 'text',
      label: { uk: 'Telegram Chat ID', en: 'Telegram Chat ID' },
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'visitsCount',
      type: 'number',
      label: { uk: 'Візитів', en: 'Visits' },
      defaultValue: 0,
      min: 0,
      admin: { position: 'sidebar', readOnly: true },
    },
    {
      name: 'noShowCount',
      type: 'number',
      label: { uk: 'Неявок', en: 'No-shows' },
      defaultValue: 0,
      min: 0,
      admin: { position: 'sidebar', readOnly: true },
    },
    {
      name: 'lastVisitAt',
      type: 'date',
      label: { uk: 'Останній візит', en: 'Last visit' },
      admin: {
        position: 'sidebar',
        readOnly: true,
        date: {
          displayFormat: 'dd.MM.yyyy HH:mm',
        },
      },
    },
    {
      name: 'quickActions',
      type: 'ui',
      label: { uk: 'Дії', en: 'Actions' },
      admin: {
        components: {
          Cell: '/components/admin/ClientActionsCell#ClientActionsCell',
        },
      },
    },
  ],
}
