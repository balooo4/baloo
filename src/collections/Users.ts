import type { CollectionConfig } from 'payload'

import { adminOnly, adminOrSelf, hideFromBarber } from '../access'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: {
    singular: { uk: 'Користувач', en: 'User' },
    plural: { uk: 'Користувачі', en: 'Users' },
  },
  admin: {
    useAsTitle: 'email',
    group: { uk: 'Система', en: 'System' },
    hidden: hideFromBarber,
  },
  access: {
    read: adminOrSelf,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  auth: true,
  fields: [
    {
      name: 'name',
      type: 'text',
      label: { uk: "Ім'я", en: 'Name' },
    },
    {
      name: 'role',
      type: 'select',
      label: { uk: 'Роль', en: 'Role' },
      required: true,
      defaultValue: 'admin',
      options: [
        { value: 'admin', label: { uk: 'Адміністратор', en: 'Admin' } },
        { value: 'barber', label: { uk: 'Барбер', en: 'Barber' } },
      ],
      admin: { position: 'sidebar' },
    },
    {
      name: 'barberProfile',
      type: 'relationship',
      relationTo: 'barbers',
      label: { uk: 'Профіль барбера', en: 'Barber profile' },
      admin: {
        position: 'sidebar',
        condition: (data) => data?.role === 'barber',
      },
      validate: (value: unknown, { siblingData }: { siblingData?: { role?: unknown } }) => {
        if (siblingData?.role === 'barber' && !value) {
          return 'Оберіть профіль барбера для цієї ролі'
        }
        return true
      },
    },
  ],
}
