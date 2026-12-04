'use client'

import Link from 'next/link'
import type { DefaultCellComponentProps, UploadFieldClient } from 'payload'
import { useEffect, useState } from 'react'

import type { Media } from '@/payload-types'

function getInitial(name: unknown): string {
  if (typeof name === 'string' && name.trim()) {
    return name.trim().charAt(0).toUpperCase()
  }
  return 'Б'
}

function extractMediaUrl(cellData: unknown): string | null {
  if (!cellData || typeof cellData !== 'object') return null
  const media = cellData as Partial<Media> & { sizes?: { thumbnail?: { url?: string | null } } }
  return media.sizes?.thumbnail?.url ?? media.url ?? null
}

export function BarberPhotoCell({
  cellData,
  collectionSlug,
  link,
  linkURL,
  rowData,
}: DefaultCellComponentProps<UploadFieldClient, Media | number | string | null | undefined>) {
  const populatedUrl = extractMediaUrl(cellData)
  const mediaId =
    typeof cellData === 'number' || typeof cellData === 'string' ? cellData : null

  const [fetched, setFetched] = useState<{ id: number | string; url: string | null } | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  useEffect(() => {
    if (populatedUrl || mediaId === null) return
    const controller = new AbortController()

    fetch(`/api/media/${mediaId}?depth=0`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<Media>) : null))
      .then((doc) => {
        if (!controller.signal.aborted) {
          setFetched({
            id: mediaId,
            url: doc?.url ?? null,
          })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFetched({ id: mediaId, url: null })
        }
      })

    return () => controller.abort()
  }, [populatedUrl, mediaId])

  const resolvedUrl =
    populatedUrl ?? (mediaId !== null && fetched?.id === mediaId ? fetched.url : null)

  const barberName = typeof rowData?.name === 'string' && rowData.name.trim() ? rowData.name : 'Барбер'

  const avatar =
    resolvedUrl && failedUrl !== resolvedUrl ? (
      <span
        style={{
          width: '34px',
          height: '34px',
          borderRadius: '9999px',
          overflow: 'hidden',
          border: '1px solid var(--theme-elevation-250)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolvedUrl}
          alt={barberName}
          onError={() => setFailedUrl(resolvedUrl)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      </span>
    ) : (
      <span
        aria-label={barberName}
        style={{
          width: '34px',
          height: '34px',
          borderRadius: '9999px',
          overflow: 'hidden',
          backgroundColor: '#141418',
          border: '1px solid var(--theme-elevation-250)',
          color: '#C8A26A',
          fontSize: '13px',
          fontWeight: 700,
          lineHeight: 1,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          userSelect: 'none',
        }}
      >
        {getInitial(rowData?.name)}
      </span>
    )

  if (link && rowData?.id) {
    const href = linkURL || `/admin/collections/${collectionSlug}/${rowData.id}`
    return (
      <Link href={href} style={{ display: 'inline-flex', textDecoration: 'none' }}>
        {avatar}
      </Link>
    )
  }

  return avatar
}
