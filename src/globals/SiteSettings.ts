import { revalidatePath } from 'next/cache'
import type { GlobalConfig } from 'payload'

import { adminOnly, anyone, hideFromBarber } from '../access'
import { seoGroup } from '../fields/seo'

export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: { uk: 'Налаштування сайту', en: 'Site settings' },
  admin: {
    group: { uk: 'Система', en: 'System' },
    hidden: hideFromBarber,
  },
  access: {
    read: anyone,
    update: adminOnly,
  },
  hooks: {
    afterChange: [
      ({ doc }) => {
        try {
          revalidatePath('/', 'layout')
        } catch {
          // Ignore when invoked outside a Next.js request context (e.g. CLI scripts).
        }
        return doc
      },
    ],
  },
  fields: [
    {
      type: 'collapsible',
      label: { uk: 'Модулі сайту', en: 'Feature flags' },
      fields: [
        {
          name: 'showCatalog',
          type: 'checkbox',
          label: { uk: 'Показувати каталог товарів', en: 'Show product catalog' },
          defaultValue: true,
        },
        {
          name: 'showCourses',
          type: 'checkbox',
          label: { uk: 'Показувати курси', en: 'Show courses' },
          defaultValue: false,
        },
        {
          name: 'bookingEnabled',
          type: 'checkbox',
          label: { uk: 'Онлайн-запис увімкнено', en: 'Online booking enabled' },
          defaultValue: true,
        },
        {
          name: 'heroImage',
          type: 'upload',
          relationTo: 'media',
          label: { uk: 'Фонове фото головної сторінки', en: 'Homepage hero background image' },
          admin: {
            description: {
              uk: 'Якщо не обрано — використовується стандартне темне фото барбершопу.',
              en: 'Falls back to the default dark barbershop background if left empty.',
            },
          },
        },
      ],
    },
    {
      type: 'collapsible',
      label: { uk: 'Фінанси та зарплата', en: 'Finance & Payroll' },
      fields: [
        {
          name: 'defaultBarberCommissionPercent',
          type: 'number',
          label: {
            uk: 'Стандартний % барбера від послуг',
            en: 'Default barber commission %',
          },
          defaultValue: 45,
          min: 0,
          max: 100,
          admin: {
            description: {
              uk: 'Використовується для всіх барберів, якщо в картці майстра не вказано індивідуальний відсоток.',
              en: 'Used for all barbers unless an individual percentage is set on the barber profile.',
            },
          },
        },
      ],
    },
    {
      type: 'collapsible',
      label: { uk: 'Контакти', en: 'Contacts' },
      fields: [
        {
          name: 'phone',
          type: 'text',
          label: { uk: 'Телефон', en: 'Phone' },
          admin: { placeholder: '+380 67 123 45 67' },
        },
        {
          name: 'address',
          type: 'text',
          label: { uk: 'Адреса', en: 'Address' },
        },
        {
          name: 'workingHours',
          type: 'text',
          label: { uk: 'Графік роботи', en: 'Working hours' },
          defaultValue: 'Пн–Сб: 10:00–20:00 · Нд: вихідний',
          admin: { placeholder: 'Пн–Сб: 10:00–20:00 · Нд: вихідний' },
        },
        {
          name: 'instagramUrl',
          type: 'text',
          label: { uk: 'Instagram (посилання)', en: 'Instagram URL' },
          validate: (value: unknown) =>
            !value || (typeof value === 'string' && /^https?:\/\/.+/.test(value))
              ? true
              : 'Посилання має починатися з http:// або https://',
          admin: { placeholder: 'https://instagram.com/...' },
        },
        {
          name: 'ordersTelegramChatId',
          type: 'text',
          label: { uk: 'Telegram Chat ID для замовлень', en: 'Orders Telegram Chat ID' },
          admin: {
            placeholder: '123456789',
            description: {
              uk: 'Сюди надходитимуть сповіщення про нові замовлення косметики (якщо порожньо — використовується TELEGRAM_ADMIN_CHAT_ID). Отримувач має спершу надіслати /start боту.',
              en: 'Receives notifications for new cosmetics orders (falls back to TELEGRAM_ADMIN_CHAT_ID). Recipient must send /start to the bot first.',
            },
          },
        },
      ],
    },
    {
      ...seoGroup('defaultSeo'),
      label: { uk: 'SEO за замовчуванням', en: 'Default SEO' },
    },
  ],
}
