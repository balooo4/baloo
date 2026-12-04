'use client'

import Link from 'next/link'
import type { DefaultCellComponentProps } from 'payload'

export function ClientActionsCell({ rowData }: DefaultCellComponentProps) {
  const clientId = rowData?.id
  if (!clientId) return null

  return (
    <Link
      href={`/admin/schedule?clientId=${clientId}`}
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '4px 10px',
        borderRadius: '6px',
        border: '1px solid rgba(200, 162, 106, 0.45)',
        backgroundColor: 'rgba(200, 162, 106, 0.14)',
        color: 'var(--baloo-gold-text, #E6C994)',
        fontSize: '12px',
        fontWeight: 600,
        textDecoration: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      + Записати
    </Link>
  )
}
