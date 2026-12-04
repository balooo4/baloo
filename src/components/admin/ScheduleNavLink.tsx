'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

export function ScheduleNavLink() {
  const pathname = usePathname()
  const isSchedule = pathname === '/admin/schedule'
  const isWorkSchedule = pathname === '/admin/work-schedule'

  return (
    <div className="baloo-nav-group">
      <div className="baloo-nav-group__label">Щоденна робота</div>
      <Link
        href="/admin/schedule"
        className={`nav__link${isSchedule ? ' active' : ''}`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ flexShrink: 0 }}
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
        <span>Журнал записів</span>
      </Link>
      <Link
        href="/admin/work-schedule"
        className={`nav__link${isWorkSchedule ? ' active' : ''}`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ flexShrink: 0 }}
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
        <span>Графік роботи</span>
      </Link>
    </div>
  )
}
