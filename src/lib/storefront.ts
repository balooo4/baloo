import configPromise from '@payload-config'
import { getPayload } from 'payload'

import type { Barber, Media, Product, Service, SiteSetting } from '@/payload-types'

export function getSiteUrl(): string {
  const url = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  return url ? url.replace(/\/+$/, '') : 'http://localhost:3000'
}

export function getMediaUrl(media: number | Media | null | undefined): string | null {
  if (!media || typeof media === 'number') return null
  return media.url ?? null
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

export function formatPriceUah(price: number): string {
  return `${new Intl.NumberFormat('uk-UA').format(price)} грн`
}

export const PRODUCT_CATEGORY_LABELS: Record<Product['category'], string> = {
  hair: 'Волосся',
  beard: 'Борода',
  styling: 'Стайлінг',
  care: 'Догляд',
}

export async function getSiteSettings(): Promise<SiteSetting> {
  const payload = await getPayload({ config: configPromise })
  return payload.findGlobal({
    slug: 'site-settings',
    overrideAccess: true,
  })
}

export async function getActiveServices(): Promise<Service[]> {
  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'services',
    where: { isActive: { equals: true } },
    sort: 'price',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })
  return res.docs
}

export async function getActiveBarbers(): Promise<Barber[]> {
  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'barbers',
    where: { isActive: { equals: true } },
    sort: 'id',
    limit: 50,
    depth: 1,
    overrideAccess: true,
  })
  return res.docs
}

export async function getCatalogProducts(): Promise<Product[]> {
  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'products',
    sort: '-inStock',
    limit: 100,
    depth: 1,
    overrideAccess: true,
  })
  return res.docs
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'products',
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 1,
    overrideAccess: true,
  })
  return res.docs[0] ?? null
}
