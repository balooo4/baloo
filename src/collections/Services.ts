import type { CollectionConfig } from 'payload'

import { anyone, authenticated } from '../access'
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
    defaultColumns: ['title', 'durationMinutes', 'price', 'isActive'],
    group: { uk: 'Барбершоп', en: 'Barbershop' },
  },
  access: {
    read: anyone,
    create: authenticated,
    update: authenticated,
    delete: authenticated,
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
          label: { uk: 'Ціна (₴)', en: 'Price (UAH)' },
          required: true,
          min: 0,
          admin: { width: '50%' },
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
