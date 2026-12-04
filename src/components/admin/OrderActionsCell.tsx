'use client'

import { useRouter } from 'next/navigation'
import type { DefaultCellComponentProps } from 'payload'
import { useState } from 'react'

export function OrderActionsCell({ rowData }: DefaultCellComponentProps) {
  const router = useRouter()
  const [submitting, setSubmitting] = useState(false)
  const [optimisticStatus, setOptimisticStatus] = useState<string | null>(null)

  const orderId = rowData?.id
  const status = optimisticStatus ?? (typeof rowData?.status === 'string' ? rowData.status : '')

  if (!orderId) return null

  if (status === 'completed') {
    return (
      <span style={{ fontSize: '12px', color: 'var(--theme-elevation-500)', whiteSpace: 'nowrap' }}>
        Видано
      </span>
    )
  }

  if (status === 'cancelled') {
    return (
      <span style={{ fontSize: '12px', color: 'var(--theme-elevation-500)', whiteSpace: 'nowrap' }}>
        Скасовано
      </span>
    )
  }

  if (status !== 'new' && status !== 'confirmed') {
    return null
  }

  return (
    <button
      type="button"
      disabled={submitting}
      onClick={async (e) => {
        e.stopPropagation()
        setSubmitting(true)
        try {
          const res = await fetch(`/api/admin/orders/${orderId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'completed' }),
          })
          if (res.ok) {
            setOptimisticStatus('completed')
            router.refresh()
          }
        } finally {
          setSubmitting(false)
        }
      }}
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
        cursor: submitting ? 'wait' : 'pointer',
        opacity: submitting ? 0.65 : 1,
        whiteSpace: 'nowrap',
      }}
    >
      {submitting ? 'Оновлення…' : '✓ Видати'}
    </button>
  )
}
