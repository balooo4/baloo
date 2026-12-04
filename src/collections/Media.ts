import type { CollectionConfig } from 'payload'

import { anyone, authenticated } from '../access'

export const Media: CollectionConfig = {
  slug: 'media',
  labels: {
    singular: { uk: 'Медіафайл', en: 'Media' },
    plural: { uk: 'Медіа', en: 'Media' },
  },
  admin: {
    group: { uk: 'Контент', en: 'Content' },
  },
  access: {
    read: anyone,
    create: authenticated,
    update: authenticated,
    delete: authenticated,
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
