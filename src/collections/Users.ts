import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: {
    singular: { uk: 'Адміністратор', en: 'Admin user' },
    plural: { uk: 'Адміністратори', en: 'Admin users' },
  },
  admin: {
    useAsTitle: 'email',
    group: { uk: 'Система', en: 'System' },
  },
  auth: true,
  fields: [
    {
      name: 'name',
      type: 'text',
      label: { uk: "Ім'я", en: 'Name' },
    },
  ],
}
