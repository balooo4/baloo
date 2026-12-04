import type { CollectionConfig } from 'payload'

import { adminOnly, anyone, authenticated, hideFromBarber } from '../access'

export const Media: CollectionConfig = {
  slug: 'media',
  labels: {
    singular: { uk: 'Медіафайл', en: 'Media' },
    plural: { uk: 'Медіа', en: 'Media' },
  },
  admin: {
    group: { uk: 'Контент', en: 'Content' },
    hidden: hideFromBarber,
  },
  access: {
    read: anyone,
    create: authenticated,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      label: { uk: 'Альтернативний текст', en: 'Alt text' },
      required: true,
    },
  ],
  upload: {
    mimeTypes: ['image/*'],
  },
}
