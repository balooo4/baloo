'use client'

import { useRouter } from 'next/navigation'
import type { DefaultCellComponentProps } from 'payload'
import { useState } from 'react'

export function ProductStockCell({ cellData, rowData }: DefaultCellComponentProps) {
  const router = useRouter()
  const productId = rowData?.id
  const serverQty = typeof cellData === 'number' ? Math.max(0, Math.floor(cellData)) : 0
  const [optimisticQty, setOptimisticQty] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const qty = optimisticQty ?? serverQty
  if (!productId) return <span>{qty}</span>

  const adjustStock = async (delta: number) => {
    const nextQty = Math.max(0, qty + delta)
    if (nextQty === qty) return
    setSaving(true)
    setOptimisticQty(nextQty)
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stockQuantity: nextQty }),
      })
      if (res.ok) {
        router.refresh()
      } else {
        setOptimisticQty(null)
      }
    } catch {
      setOptimisticQty(null)
    } finally {
      setSaving(false)
    }
  }

  const countColor =
    qty === 0
      ? 'var(--theme-error-500, #ef4444)'
      : qty <= 2
        ? '#d97706'
        : 'var(--theme-text)'

  const btnStyle: React.CSSProperties = {
    padding: '2px 7px',
    borderRadius: '4px',
    border: '1px solid var(--theme-elevation-200)',
    backgroundColor: 'var(--theme-elevation-100)',
    color: 'var(--theme-text)',
    fontSize: '11.5px',
    fontWeight: 600,
    cursor: saving ? 'wait' : 'pointer',
    opacity: saving ? 0.6 : 1,
    lineHeight: 1.4,
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        whiteSpace: 'nowrap',
      }}
    >
      <button
        type="button"
        disabled={saving || qty <= 0}
        onClick={() => void adjustStock(-1)}
        style={{ ...btnStyle, opacity: saving || qty <= 0 ? 0.4 : 1 }}
        title="Зменшити на 1"
      >
        −1
      </button>
      <span
        style={{
          minWidth: '28px',
          textAlign: 'center',
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          color: countColor,
        }}
      >
        {qty}
      </span>
      <button
        type="button"
        disabled={saving}
        onClick={() => void adjustStock(1)}
        style={btnStyle}
        title="Додати 1"
      >
        +1
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => void adjustStock(5)}
        style={{
          ...btnStyle,
          borderColor: 'rgba(200, 162, 106, 0.45)',
          backgroundColor: 'rgba(200, 162, 106, 0.14)',
          color: 'var(--baloo-gold-text, #E6C994)',
        }}
        title="Додати 5"
      >
        +5
      </button>
    </div>
  )
}
