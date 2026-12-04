import type { GroupField } from 'payload'

export const seoGroup = (name = 'seo'): GroupField => ({
  name,
  type: 'group',
  label: { uk: 'SEO', en: 'SEO' },
  fields: [
    {
      name: 'metaTitle',
      type: 'text',
      label: { uk: 'Meta title', en: 'Meta title' },
      maxLength: 70,
    },
    {
      name: 'metaDescription',
      type: 'textarea',
      label: { uk: 'Meta description', en: 'Meta description' },
      maxLength: 170,
    },
  ],
})
