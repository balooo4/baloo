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

  const updateOrderStatus = async (nextStatus: 'confirmed' | 'completed' | 'cancelled') => {
    if (
      nextStatus === 'cancelled' &&
      !window.confirm('Скасувати замовлення та повернути товар на склад?')
    ) {
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (res.ok) {
        setOptimisticStatus(nextStatus)
        router.refresh()
      }
    } finally {
      setSubmitting(false)
    }
  }

  const baseBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '4px 8px',
    borderRadius: '6px',
    fontSize: '11.5px',
    fontWeight: 600,
    cursor: submitting ? 'wait' : 'pointer',
    opacity: submitting ? 0.65 : 1,
    whiteSpace: 'nowrap',
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}
    >
      {status === 'new' && (
        <button
          type="button"
          disabled={submitting}
          onClick={() => void updateOrderStatus('confirmed')}
          style={{
            ...baseBtnStyle,
            border: '1px solid rgba(16, 185, 129, 0.45)',
            backgroundColor: 'rgba(16, 185, 129, 0.14)',
            color: 'var(--theme-success-500, #10b981)',
          }}
        >
          ✓ Підтвердити
        </button>
      )}
      <button
        type="button"
        disabled={submitting}
        onClick={() => void updateOrderStatus('completed')}
        style={{
          ...baseBtnStyle,
          border: '1px solid rgba(200, 162, 106, 0.45)',
          backgroundColor: 'rgba(200, 162, 106, 0.14)',
          color: 'var(--baloo-gold-text, #E6C994)',
        }}
      >
        📦 Видати
      </button>
      <button
        type="button"
        disabled={submitting}
        title="Скасувати замовлення"
        aria-label="Скасувати замовлення"
        onClick={() => void updateOrderStatus('cancelled')}
        style={{
          ...baseBtnStyle,
          border: '1px solid rgba(239, 68, 68, 0.4)',
          backgroundColor: 'rgba(239, 68, 68, 0.12)',
          color: 'var(--theme-error-500, #ef4444)',
        }}
      >
        ✕
      </button>
    </div>
  )
}
