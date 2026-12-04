'use client'

import { useAuth } from '@payloadcms/ui'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { Media, User } from '@/payload-types'

type SurfaceMode = 'opaque' | 'transparent-dark' | 'transparent-light' | 'fallback'

function getInitial(user: User | null | undefined): string {
  const source = user?.name?.trim() || user?.email?.trim() || 'B'
  return source.charAt(0).toUpperCase()
}

function detectImageSurface(img: HTMLImageElement): SurfaceMode {
  try {
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return 'fallback'

    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)

    let hasTransparency = false
    let visibleCount = 0
    let lumSum = 0

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]
      if (a < 250) {
        hasTransparency = true
      }
      if (a >= 50) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
        lumSum += lum
        visibleCount += 1
      }
    }

    if (!hasTransparency) return 'opaque'
    if (visibleCount === 0) return 'fallback'

    return lumSum / visibleCount < 128 ? 'transparent-dark' : 'transparent-light'
  } catch {
    return 'fallback'
  }
}

export function AdminAvatar() {
  const { user } = useAuth<User>()
  const avatarField = user?.avatar

  const populatedUrl =
    avatarField && typeof avatarField === 'object' ? (avatarField as Media).url ?? null : null
  const avatarId =
    typeof avatarField === 'number' || typeof avatarField === 'string' ? avatarField : null

  const imgRef = useRef<HTMLImageElement | null>(null)
  const [fetched, setFetched] = useState<{ id: number | string; url: string | null } | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [surface, setSurface] = useState<{ url: string; mode: SurfaceMode } | null>(null)

  const analyzeSurface = useCallback((img: HTMLImageElement, url: string) => {
    const detected = detectImageSurface(img)
    setSurface({ url, mode: detected })
  }, [])

  useEffect(() => {
    if (populatedUrl || avatarId === null) return
    const controller = new AbortController()

    fetch(`/api/media/${avatarId}?depth=0`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<Media>) : null))
      .then((doc) => {
        if (!controller.signal.aborted) {
          setFetched({ id: avatarId, url: doc?.url ?? null })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFetched({ id: avatarId, url: null })
        }
      })

    return () => controller.abort()
  }, [populatedUrl, avatarId])

  const resolvedUrl =
    populatedUrl ?? (avatarId !== null && fetched?.id === avatarId ? fetched.url : null)

  useEffect(() => {
    if (!resolvedUrl) return
    let cancelled = false
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      queueMicrotask(() => {
        if (!cancelled) {
          analyzeSurface(img, resolvedUrl)
        }
      })
    }
    return () => {
      cancelled = true
    }
  }, [resolvedUrl, analyzeSurface])

  if (resolvedUrl && failedUrl !== resolvedUrl) {
    const mode: SurfaceMode = surface?.url === resolvedUrl ? surface.mode : 'opaque'
    const isTransparent = mode !== 'opaque'

    const backgroundColor =
      mode === 'transparent-dark'
        ? '#F4F2EE'
        : mode === 'transparent-light'
          ? '#141418'
          : mode === 'fallback'
            ? '#787880'
            : 'transparent'

    return (
      <span
        style={{
          width: '28px',
          height: '28px',
          borderRadius: '9999px',
          overflow: 'hidden',
          border: '1px solid var(--theme-elevation-250)',
          backgroundColor,
          padding: isTransparent ? '3px' : '0',
          boxSizing: 'border-box',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          src={resolvedUrl}
          alt={user?.name || 'Профіль'}
          onLoad={(e) => analyzeSurface(e.currentTarget, resolvedUrl)}
          onError={() => setFailedUrl(resolvedUrl)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: isTransparent ? 'contain' : 'cover',
            display: 'block',
          }}
        />
      </span>
    )
  }

  return (
    <span
      title={user?.name || 'Профіль'}
      aria-label={user?.name || 'Профіль'}
      style={{
        width: '28px',
        height: '28px',
        borderRadius: '9999px',
        overflow: 'hidden',
        backgroundColor: '#141418',
        color: '#C8A26A',
        border: '1px solid var(--theme-elevation-250)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '12px',
        fontWeight: 700,
        lineHeight: 1,
        flexShrink: 0,
      }}
    >
      {getInitial(user)}
    </span>
  )
}
