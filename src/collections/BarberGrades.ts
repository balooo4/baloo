import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'

import { adminOnly, anyone, hideFromBarber } from '../access'
import { slugify } from '../utilities/slugify'

export const BarberGrades: CollectionConfig = {
  slug: 'barber-grades',
  labels: {
    singular: { uk: 'Грейд', en: 'Grade' },
    plural: { uk: 'Грейди', en: 'Grades' },
  },
  defaultSort: 'sortOrder',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['sortOrder', 'name', 'updatedAt'],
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
      label: { uk: 'Назва грейду', en: 'Grade name' },
      required: true,
      unique: true,
    },
    {
      name: 'slug',
      type: 'text',
      label: { uk: 'Системний код', en: 'System code' },
      required: true,
      unique: true,
      index: true,
      admin: {
        position: 'sidebar',
        description: {
          uk: 'Генерується автоматично з назви, якщо залишити порожнім.',
          en: 'Generated automatically from name if left blank.',
        },
      },
      hooks: {
        beforeValidate: [
          ({ value, data, originalDoc }) => {
            if (typeof value === 'string' && value.trim().length > 0) {
              return slugify(value)
            }
            const source = data?.name ?? originalDoc?.name
            if (typeof source === 'string' && source.trim().length > 0) {
              return slugify(source)
            }
            return value
          },
        ],
      },
    },
    {
      name: 'sortOrder',
      type: 'number',
      label: { uk: 'Позиція у списку', en: 'List position' },
      min: 1,
      admin: {
        position: 'sidebar',
        description: {
          uk: '1 — перший у списку, 2 — другий і т.д.',
          en: '1 = first in the list, 2 = second, etc.',
        },
      },
    },
  ],
  hooks: {
    beforeValidate: [
      async ({ data, operation, req }) => {
        if (!data || operation !== 'create') return data
        if (typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)) {
          return data
        }

        const latest = await req.payload.find({
          collection: 'barber-grades',
          sort: '-sortOrder',
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        })
        const currentMax = latest.docs[0]?.sortOrder ?? 0
        data.sortOrder = Math.max(0, currentMax) + 1
        return data
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const referencingBarbers = await req.payload.find({
          collection: 'barbers',
          where: { grade: { equals: id } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        })

        if (referencingBarbers.totalDocs > 0) {
          throw new APIError(
            'Спочатку змініть грейд у барберів, яким призначено цей грейд.',
            400,
          )
        }
      },
    ],
  },
}
