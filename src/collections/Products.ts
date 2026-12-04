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
    defaultColumns: ['title', 'category', 'price', 'stockQuantity', 'inStock'],
    group: { uk: 'Магазин', en: 'Shop' },
    hidden: hideFromBarber,
  },
  access: {
    read: anyone,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  hooks: {
    beforeChange: [
      ({ data, originalDoc }) => {
        if (!data) return data
        const rawQty =
          typeof data.stockQuantity === 'number'
            ? data.stockQuantity
            : typeof originalDoc?.stockQuantity === 'number'
              ? originalDoc.stockQuantity
              : 0
        const safeQty = Math.max(0, Math.floor(rawQty))
        data.stockQuantity = safeQty
        data.inStock = safeQty > 0
        return data
      },
    ],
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
      name: 'stockQuantity',
      type: 'number',
      label: { uk: 'Залишок на складі (шт)', en: 'Stock quantity' },
      defaultValue: 0,
      min: 0,
      required: true,
      admin: {
        position: 'sidebar',
        components: {
          Cell: '/components/admin/ProductStockCell#ProductStockCell',
        },
      },
    },
    {
      name: 'inStock',
      type: 'checkbox',
      label: { uk: 'В наявності', en: 'In stock' },
      defaultValue: false,
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: {
          uk: 'Оновлюється автоматично: увімкнено, коли залишок > 0.',
          en: 'Updated automatically: enabled when stock > 0.',
        },
      },
    },
    seoGroup(),
  ],
}
