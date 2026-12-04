import { redirect } from 'next/navigation'
import type { ServerProps } from 'payload'

export function BarberDashboardRedirect({ user }: ServerProps) {
  if ((user as { role?: string | null } | null | undefined)?.role === 'barber') {
    redirect('/admin/schedule')
  }
  return null
}
