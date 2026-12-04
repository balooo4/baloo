import type { FieldHook, TextField } from 'payload'

import { slugify } from '../utilities/slugify'

/**
 * Unique, indexed slug field. If left empty, it is generated from `sourceField`
 * (with Ukrainian transliteration). If filled manually, it is normalised.
 */
export const slugField = (sourceField: string): TextField => {
  const formatSlug: FieldHook = ({ value, data, originalDoc }) => {
    if (typeof value === 'string' && value.trim().length > 0) {
      return slugify(value)
    }
    const source = data?.[sourceField] ?? originalDoc?.[sourceField]
    if (typeof source === 'string' && source.trim().length > 0) {
      return slugify(source)
    }
    return value
  }

  return {
    name: 'slug',
    type: 'text',
    label: { uk: 'URL-адреса', en: 'URL slug' },
    required: true,
    unique: true,
    index: true,
    admin: {
      position: 'sidebar',
      description: {
        uk: 'Генерується автоматично з назви, якщо залишити порожнім.',
        en: 'Generated from the title if left empty.',
      },
    },
    hooks: {
      beforeValidate: [formatSlug],
    },
  }
}
