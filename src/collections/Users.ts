import type { CollectionConfig } from 'payload'

import { adminOnly, adminOrSelf, hideFromBarber, isAdminUser } from '../access'
import { extractRelationshipId } from '../lib/booking'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: {
    singular: { uk: 'Користувач', en: 'User' },
    plural: { uk: 'Користувачі', en: 'Users' },
  },
  admin: {
    useAsTitle: 'email',
    group: { uk: 'Система', en: 'System' },
    hidden: hideFromBarber,
  },
  access: {
    read: adminOrSelf,
    create: adminOnly,
    update: adminOrSelf,
    delete: adminOnly,
  },
  auth: true,
  hooks: {
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        if (req.context?.skipBarberSync) return doc

        const barberId = extractRelationshipId(doc.barberProfile)
        if (!barberId) return doc

        const nameChanged = doc.name !== previousDoc?.name
        const prevAvatarId = extractRelationshipId(previousDoc?.avatar)
        const nextAvatarId = extractRelationshipId(doc.avatar)
        const avatarChanged = nextAvatarId !== prevAvatarId

        if (!nameChanged && !avatarChanged) return doc

        const patch: Record<string, unknown> = {}
        if (nameChanged && typeof doc.name === 'string' && doc.name.trim()) {
          patch.name = doc.name.trim()
        }
        if (avatarChanged) {
          patch.photo = nextAvatarId
        }

        if (Object.keys(patch).length > 0) {
          await req.payload.update({
            collection: 'barbers',
            id: barberId,
            data: patch,
            overrideAccess: true,
            context: { ...req.context, skipBarberSync: true },
          })
        }

        return doc
      },
    ],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: { uk: "Ім'я", en: 'Name' },
    },
    {
      name: 'avatar',
      type: 'upload',
      relationTo: 'media',
      label: { uk: 'Аватар', en: 'Avatar' },
    },
    {
      name: 'role',
      type: 'select',
      label: { uk: 'Роль', en: 'Role' },
      required: true,
      defaultValue: 'admin',
      access: {
        update: ({ req: { user } }) => isAdminUser(user),
      },
      options: [
        { value: 'admin', label: { uk: 'Адміністратор', en: 'Admin' } },
        { value: 'barber', label: { uk: 'Барбер', en: 'Barber' } },
      ],
      admin: { position: 'sidebar' },
    },
    {
      name: 'barberProfile',
      type: 'relationship',
      relationTo: 'barbers',
      label: { uk: 'Профіль барбера', en: 'Barber profile' },
      access: {
        update: ({ req: { user } }) => isAdminUser(user),
      },
      admin: {
        position: 'sidebar',
        condition: (data) => data?.role === 'barber',
      },
      validate: (value: unknown, { siblingData }: { siblingData?: { role?: unknown } }) => {
        if (siblingData?.role === 'barber' && !value) {
          return 'Оберіть профіль барбера для цієї ролі'
        }
        return true
      },
    },
  ],
}
