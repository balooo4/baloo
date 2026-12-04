import '../bot/env'

import configPromise from '@payload-config'
import { getPayload } from 'payload'

const DEFAULT_GRADES = [
  { name: 'Барбер', slug: 'barber', sortOrder: 1 },
  { name: 'Старший барбер', slug: 'senior', sortOrder: 2 },
  { name: 'Топ-барбер', slug: 'top', sortOrder: 3 },
] as const

const NORMALIZED_ORDER_BY_SLUG: Record<string, number> = {
  barber: 1,
  senior: 2,
  top: 3,
  ambasador: 4,
  ambassador: 4,
}

const KNOWN_BARBER_GRADE_BY_NAME: Record<string, string> = {
  Illya: 'top',
  Artur: 'barber',
}

async function main() {
  const payload = await getPayload({ config: configPromise })

  const gradeIdBySlug = new Map<string, number>()

  for (const g of DEFAULT_GRADES) {
    const existing = await payload.find({
      collection: 'barber-grades',
      where: { slug: { equals: g.slug } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })

    if (existing.docs[0]) {
      gradeIdBySlug.set(g.slug, existing.docs[0].id)
      if (existing.docs[0].sortOrder !== g.sortOrder) {
        await payload.update({
          collection: 'barber-grades',
          id: existing.docs[0].id,
          overrideAccess: true,
          data: { sortOrder: g.sortOrder },
        })
      }
    } else {
      const created = await payload.create({
        collection: 'barber-grades',
        overrideAccess: true,
        data: {
          name: g.name,
          slug: g.slug,
          sortOrder: g.sortOrder,
        },
      })
      gradeIdBySlug.set(g.slug, created.id)
    }
  }

  const barbersRes = await payload.find({
    collection: 'barbers',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })

  let updatedBarbers = 0
  for (const barber of barbersRes.docs) {
    if (barber.grade) continue
    const targetSlug = KNOWN_BARBER_GRADE_BY_NAME[barber.name] ?? 'barber'
    const gradeId = gradeIdBySlug.get(targetSlug) ?? gradeIdBySlug.get('barber')
    if (!gradeId) continue

    await payload.update({
      collection: 'barbers',
      id: barber.id,
      overrideAccess: true,
      data: {
        grade: gradeId,
      },
    })
    updatedBarbers += 1
  }

  const servicesRes = await payload.find({
    collection: 'services',
    where: { title: { equals: 'Стрижка' } },
    limit: 5,
    depth: 0,
    overrideAccess: true,
  })

  let updatedServices = 0
  const seniorId = gradeIdBySlug.get('senior')
  const topId = gradeIdBySlug.get('top')

  for (const svc of servicesRes.docs) {
    if (Array.isArray(svc.gradeOverrides) && svc.gradeOverrides.length > 0) continue
    const overrides: Array<{ grade: number; price?: number }> = []
    if (seniorId) overrides.push({ grade: seniorId, price: 600 })
    if (topId) overrides.push({ grade: topId, price: 800 })
    if (overrides.length > 0) {
      await payload.update({
        collection: 'services',
        id: svc.id,
        overrideAccess: true,
        data: {
          gradeOverrides: overrides,
        },
      })
      updatedServices += 1
    }
  }

  // Normalize sortOrder on any additional existing grades (e.g. Ambasador -> 4)
  const allGrades = await payload.find({
    collection: 'barber-grades',
    sort: 'id',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })
  let nextSeq = 4
  for (const grade of allGrades.docs) {
    const slugLower = grade.slug.toLowerCase()
    const targetOrder = NORMALIZED_ORDER_BY_SLUG[slugLower]
    if (targetOrder !== undefined) {
      if (grade.sortOrder !== targetOrder) {
        await payload.update({
          collection: 'barber-grades',
          id: grade.id,
          overrideAccess: true,
          data: { sortOrder: targetOrder },
        })
      }
    } else if (!grade.sortOrder || grade.sortOrder >= 10) {
      await payload.update({
        collection: 'barber-grades',
        id: grade.id,
        overrideAccess: true,
        data: { sortOrder: nextSeq },
      })
      nextSeq += 1
    }
  }

  console.log(
    `[migrate-grades] Done. Grades: ${allGrades.docs.length}, Barbers updated: ${updatedBarbers}, Services updated: ${updatedServices}`,
  )
  process.exit(0)
}

main().catch((err) => {
  console.error('[migrate-grades] Failed:', err)
  process.exit(1)
})
