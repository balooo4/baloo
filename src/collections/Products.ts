import type { CollectionConfig } from 'payload'

import { adminOnly, anyone, hideFromBarber } from '../access'
import { seoGroup } from '../fields/seo'
import { slugField } from '../fields/slug'

export const Products: CollectionConfig = {
  slug: 'products',
  labels: {
    singular: { uk: 'Товар', en: 'Product' },
    plural: { uk: 'Товари', en: 'Products' },
  },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', 'price', 'inStock'],
    group: { uk: 'Магазин', en: 'Shop' },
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
          name: 'category',
          type: 'select',
          label: { uk: 'Категорія', en: 'Category' },
          required: true,
          index: true,
          options: [
            { value: 'hair', label: { uk: 'Волосся', en: 'Hair' } },
            { value: 'beard', label: { uk: 'Борода', en: 'Beard' } },
            { value: 'styling', label: { uk: 'Стайлінг', en: 'Styling' } },
            { value: 'care', label: { uk: 'Догляд', en: 'Care' } },
          ],
          admin: { width: '33%' },
        },
        {
          name: 'price',
          type: 'number',
          label: { uk: 'Ціна (₴)', en: 'Price (UAH)' },
          required: true,
          min: 0,
          admin: { width: '33%' },
        },
        {
          name: 'volume',
          type: 'text',
          label: { uk: "Об'єм", en: 'Volume' },
          admin: { width: '33%', placeholder: '100 мл' },
        },
      ],
    },
    {
      name: 'images',
      type: 'array',
      label: { uk: 'Зображення', en: 'Images' },
      labels: {
        singular: { uk: 'Зображення', en: 'Image' },
        plural: { uk: 'Зображення', en: 'Images' },
      },
      fields: [
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
          label: { uk: 'Зображення', en: 'Image' },
          required: true,
        },
      ],
    },
    {
      name: 'description',
      type: 'richText',
      label: { uk: 'Опис', en: 'Description' },
    },
    {
      name: 'inStock',
      type: 'checkbox',
      label: { uk: 'В наявності', en: 'In stock' },
      defaultValue: true,
      index: true,
      admin: { position: 'sidebar' },
    },
    seoGroup(),
  ],
}
