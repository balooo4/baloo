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
    defaultColumns: ['title', 'durationMinutes', 'price', 'isActive'],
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
          label: { uk: 'Базова тривалість, хв', en: 'Base duration, min' },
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
          label: { uk: 'Базова ціна, ₴', en: 'Base price, UAH' },
          required: true,
          min: 0,
          admin: { width: '50%' },
        },
      ],
    },
    {
      name: 'gradeOverrides',
      type: 'array',
      label: { uk: 'Ціни та тривалість за грейдами', en: 'Grade price & duration overrides' },
      labels: {
        singular: { uk: 'Грейд', en: 'Grade' },
        plural: { uk: 'Грейди', en: 'Grades' },
      },
      admin: {
        isSortable: false,
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'grade',
              type: 'relationship',
              relationTo: 'barber-grades',
              label: { uk: 'Грейд', en: 'Grade' },
              required: true,
              admin: {
                width: '50%',
                allowCreate: false,
                allowEdit: false,
              },
            },
            {
              name: 'price',
              type: 'number',
              label: { uk: 'Ціна, ₴', en: 'Price, UAH' },
              min: 0,
              admin: { width: '25%' },
            },
            {
              name: 'durationMinutes',
              type: 'number',
              label: { uk: 'Тривалість, хв', en: 'Duration, min' },
              min: 15,
              admin: { width: '25%', step: 15 },
            },
          ],
        },
      ],
    },
    {
      name: 'barberOverrides',
      type: 'array',
      label: { uk: 'Індивідуальні умови для барберів', en: 'Individual barber overrides' },
      labels: {
        singular: { uk: 'Виняток', en: 'Override' },
        plural: { uk: 'Винятки', en: 'Overrides' },
      },
      admin: {
        isSortable: false,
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
              admin: {
                width: '50%',
                allowCreate: false,
                allowEdit: false,
              },
            },
            {
              name: 'price',
              type: 'number',
              label: { uk: 'Ціна (₴)', en: 'Price (UAH)' },
              min: 0,
              admin: { width: '25%' },
            },
            {
              name: 'durationMinutes',
              type: 'number',
              label: { uk: 'Тривалість (хв)', en: 'Duration (min)' },
              min: 15,
              admin: { width: '25%', step: 15 },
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
