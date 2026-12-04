import type { CollectionConfig } from 'payload'

import { adminOnly, anyone, hideFromBarber } from '../access'
import { slugField } from '../fields/slug'

export const ALLOWED_DURATIONS = [30, 45, 60] as const

export const Services: CollectionConfig = {
  slug: 'services',
  labels: {
    singular: { uk: 'Послуга', en: 'Service' },
    plural: { uk: 'Послуги', en: 'Services' },
  },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'durationMinutes', 'price', 'seniorPrice', 'topPrice', 'isActive'],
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
      name: 'title',
      type: 'text',
      label: { uk: 'Назва', en: 'Title' },
      required: true,
    },
    slugField('title'),
    {
      type: 'row',
      fields: [
        {
          name: 'durationMinutes',
          type: 'number',
          label: { uk: 'Тривалість (хв)', en: 'Duration (min)' },
          required: true,
          defaultValue: 60,
          validate: (value: unknown) =>
            typeof value === 'number' &&
            (ALLOWED_DURATIONS as readonly number[]).includes(value)
              ? true
              : `Допустима тривалість: ${ALLOWED_DURATIONS.join(', ')} хв`,
          admin: {
            width: '50%',
            step: 15,
            description: { uk: '30, 45 або 60 хвилин', en: '30, 45 or 60 minutes' },
          },
        },
        {
          name: 'price',
          type: 'number',
          label: { uk: 'Базова ціна (Барбер), ₴', en: 'Base price (Barber), UAH' },
          required: true,
          min: 0,
          admin: { width: '50%' },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'seniorPrice',
          type: 'number',
          label: { uk: 'Ціна: Старший барбер, ₴', en: 'Senior barber price, UAH' },
          min: 0,
          admin: {
            width: '50%',
            description: {
              uk: 'Необовʼязково — якщо порожньо, використовується базова ціна.',
              en: 'Optional — falls back to base price when empty.',
            },
          },
        },
        {
          name: 'topPrice',
          type: 'number',
          label: { uk: 'Ціна: Топ-барбер, ₴', en: 'Top barber price, UAH' },
          min: 0,
          admin: {
            width: '50%',
            description: {
              uk: 'Необовʼязково — якщо порожньо, використовується базова ціна.',
              en: 'Optional — falls back to base price when empty.',
            },
          },
        },
      ],
    },
    {
      name: 'barberOverrides',
      type: 'array',
      label: { uk: 'Індивідуальні ціни для барберів', en: 'Individual barber price overrides' },
      labels: {
        singular: { uk: 'Виняток', en: 'Override' },
        plural: { uk: 'Винятки', en: 'Overrides' },
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'barber',
              type: 'relationship',
              relationTo: 'barbers',
              label: { uk: 'Барбер', en: 'Barber' },
              required: true,
              admin: { width: '50%' },
            },
            {
              name: 'price',
              type: 'number',
              label: { uk: 'Ціна (₴)', en: 'Price (UAH)' },
              required: true,
              min: 0,
              admin: { width: '50%' },
            },
          ],
        },
      ],
    },
    {
      name: 'barbers',
      type: 'relationship',
      relationTo: 'barbers',
      hasMany: true,
      label: { uk: 'Барбери, що виконують послугу', en: 'Barbers' },
    },
    {
      name: 'isActive',
      type: 'checkbox',
      label: { uk: 'Активна', en: 'Active' },
      defaultValue: true,
      index: true,
      admin: { position: 'sidebar' },
    },
  ],
}
