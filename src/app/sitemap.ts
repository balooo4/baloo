import type { MetadataRoute } from 'next'

import { getCatalogProducts, getSiteSettings, getSiteUrl } from '@/lib/storefront'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl()
  const settings = await getSiteSettings()
  const now = new Date()

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1,
    },
  ]

  if (settings.bookingEnabled !== false) {
    entries.push({
      url: `${siteUrl}/booking`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.9,
    })
  }

  if (settings.showCatalog) {
    entries.push({
      url: `${siteUrl}/catalog`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    })

    const products = await getCatalogProducts()
    for (const product of products) {
      entries.push({
        url: `${siteUrl}/catalog/${product.slug}`,
        lastModified: new Date(product.updatedAt),
        changeFrequency: 'weekly',
        priority: 0.7,
      })
    }
  }

  if (settings.showCourses) {
    entries.push({
      url: `${siteUrl}/courses`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.6,
    })
  }

  return entries
}
