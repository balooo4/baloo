'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

export function ScheduleNavLink() {
  const pathname = usePathname()
  const active = pathname === '/admin/schedule'

  return (
    <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--theme-elevation-150)' }}>
      <Link
        href="/admin/schedule"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '8px 10px',
          borderRadius: '4px',
          fontSize: '13px',
          fontWeight: 600,
          textDecoration: 'none',
          color: active ? '#0B0B0D' : 'var(--theme-text)',
          backgroundColor: active ? '#C8A26A' : 'var(--theme-elevation-100)',
        }}
      >
        <span aria-hidden="true">📅</span>
        <span>Журнал записів</span>
      </Link>
    </div>
  )
}
