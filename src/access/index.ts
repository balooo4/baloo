import type { Access } from 'payload'

type UserWithRole = { id?: number | string; role?: string | null } | null | undefined

export function isAdminUser(user: UserWithRole): boolean {
  return Boolean(user && user.role !== 'barber')
}

export function hideFromBarber({ user }: { user?: UserWithRole }): boolean {
  return user?.role === 'barber'
}

/** Anyone (including anonymous visitors) may read. */
export const anyone: Access = () => true

/** Any logged-in user (admin or barber). */
export const authenticated: Access = ({ req: { user } }) => Boolean(user)

/** Only admin users (including legacy users with undefined role). */
export const adminOnly: Access = ({ req: { user } }) => isAdminUser(user as UserWithRole)

/** Admins read all users; barbers can only read their own user record for auth session checks. */
export const adminOrSelf: Access = ({ req: { user } }) => {
  if (!user) return false
  if (isAdminUser(user as UserWithRole)) return true
  return { id: { equals: user.id } }
}
