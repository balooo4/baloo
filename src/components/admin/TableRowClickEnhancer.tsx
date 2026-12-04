'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export function TableRowClickEnhancer() {
  const router = useRouter()

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return

      const row = target.closest('.collection-list table tbody tr')
      if (!row) return

      // Let interactive controls inside cells handle their own clicks normally.
      if (
        target.closest(
          'a, button, input, select, textarea, label, [role="button"], .cell-quickActions, .cell-stockQuantity',
        )
      ) {
        return
      }

      const editLink = row.querySelector<HTMLAnchorElement>('a[href*="/admin/collections/"]')
      if (!editLink) return

      const href = editLink.getAttribute('href')
      if (!href) return

      if (e.metaKey || e.ctrlKey || e.shiftKey) {
        window.open(href, '_blank', 'noopener,noreferrer')
        return
      }

      router.push(href)
    }

    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [router])

  return null
}
