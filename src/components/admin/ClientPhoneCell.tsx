'use client'

import type { DefaultCellComponentProps, TextFieldClient } from 'payload'

export function ClientPhoneCell({
  cellData,
}: DefaultCellComponentProps<TextFieldClient, string | null | undefined>) {
  const phone = typeof cellData === 'string' ? cellData.trim() : ''
  if (!phone) {
    return <span style={{ color: 'var(--theme-elevation-450)' }}>—</span>
  }

  const telHref = phone.replace(/[^\d+]/g, '')

  return (
    <a
      href={`tel:${telHref}`}
      onClick={(e) => e.stopPropagation()}
      style={{
        color: 'var(--baloo-gold-text, #E6C994)',
        textDecoration: 'none',
        fontWeight: 500,
        whiteSpace: 'nowrap',
      }}
    >
      {phone}
    </a>
  )
}
