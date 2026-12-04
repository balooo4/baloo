import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { en } from '@payloadcms/translations/languages/en'
import { uk } from '@payloadcms/translations/languages/uk'
import path from 'path'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { fileURLToPath } from 'url'

import { Appointments } from './collections/Appointments'
import { BarberGrades } from './collections/BarberGrades'
import { Barbers } from './collections/Barbers'
import { BlockedSlots } from './collections/BlockedSlots'
import { Clients } from './collections/Clients'
import { Media } from './collections/Media'
import { Orders } from './collections/Orders'
import { Products } from './collections/Products'
import { Services } from './collections/Services'
import { Users } from './collections/Users'
import { WorkSchedules } from './collections/WorkSchedules'
import { SiteSettings } from './globals/SiteSettings'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    dateFormat: 'dd.MM.yyyy, HH:mm',
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      title: 'Панель керування',
      titleSuffix: ' — Baloo Barbers',
      icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/icon.svg' }],
    },
    avatar: {
      Component: '/components/admin/AdminAvatar#AdminAvatar',
    },
    components: {
      graphics: {
        Logo: '/components/admin/AdminLogo#AdminLogo',
        Icon: '/components/admin/AdminIcon#AdminIcon',
      },
      beforeDashboard: ['/components/admin/BarberDashboardRedirect#BarberDashboardRedirect'],
      afterNavLinks: [
        '/components/admin/ScheduleNavLink#ScheduleNavLink',
        '/components/admin/TableRowClickEnhancer#TableRowClickEnhancer',
      ],
      views: {
        schedule: {
          Component: '/components/admin/ScheduleView#ScheduleView',
          path: '/schedule',
          meta: {
            title: 'Журнал записів',
          },
        },
        workSchedule: {
          Component: '/components/admin/WorkScheduleView#WorkScheduleView',
          path: '/work-schedule',
          meta: {
            title: 'Графік роботи',
          },
        },
        analytics: {
          Component: '/components/admin/AnalyticsView#AnalyticsView',
          path: '/analytics',
          meta: {
            title: 'Аналітика',
          },
        },
      },
    },
  },
  i18n: {
    supportedLanguages: { uk, en },
    fallbackLanguage: 'uk',
    translations: {
      uk: {
        general: {
          payloadSettings: 'Налаштування інтерфейсу',
        },
      },
    },
  },
  collections: [
    Barbers,
    BarberGrades,
    Services,
    Appointments,
    Clients,
    BlockedSlots,
    WorkSchedules,
    Products,
    Orders,
    Media,
    Users,
  ],
  globals: [SiteSettings],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URI || '',
    },
  }),
  sharp,
  plugins: [],
})
