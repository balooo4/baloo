import type { CollectionConfig } from 'payload'

import { authenticated } from '../access'
import { timeRangeFields } from '../fields/timeRange'

export const BlockedSlots: CollectionConfig = {
  slug: 'blocked-slots',
  labels: {
    singular: { uk: 'Заблокований час', en: 'Blocked slot' },
    plural: { uk: 'Заблокований час', en: 'Blocked slots' },
  },
  admin: {
    useAsTitle: 'reason',
    defaultColumns: ['barber', 'startTime', 'endTime', 'reason'],
    group: { uk: 'Записи', en: 'Bookings' },
    description: {
      uk: 'Перерви, відпустки, лікарняні — час, коли барбер недоступний для запису.',
      en: 'Breaks, vacations, sick days — time when a barber cannot be booked.',
    },
  },
  access: {
    read: authenticated,
    create: authenticated,
    update: authenticated,
    delete: authenticated,
  },
  indexes: [{ fields: ['barber', 'startTime'] }],
  fields: [
    {
      name: 'barber',
      type: 'relationship',
      relationTo: 'barbers',
      label: { uk: 'Барбер', en: 'Barber' },
      required: true,
      index: true,
    },
    {
      type: 'row',
      fields: timeRangeFields(),
    },
    {
      name: 'reason',
      type: 'text',
      label: { uk: 'Причина', en: 'Reason' },
      admin: { placeholder: 'Відпустка, перерва…' },
    },
  ],
}
