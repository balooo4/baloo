import { DefaultTemplate } from '@payloadcms/next/templates'
import { redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'

import { getKyivDateString } from '@/lib/availability'

import { WorkScheduleMatrix } from './WorkScheduleMatrix'

export function WorkScheduleView({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
  if (!initPageResult.req.user) {
    redirect('/admin/login?redirect=/admin/work-schedule')
  }

  return (
    <DefaultTemplate
      className="baloo-work-schedule-view"
      i18n={initPageResult.req.i18n}
      locale={initPageResult.locale}
      params={params}
      payload={initPageResult.req.payload}
      permissions={initPageResult.permissions}
      req={initPageResult.req}
      searchParams={searchParams}
      user={initPageResult.req.user}
      visibleEntities={initPageResult.visibleEntities}
    >
      <WorkScheduleMatrix initialDate={getKyivDateString(new Date())} />
    </DefaultTemplate>
  )
}
