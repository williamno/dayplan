import { db, getActivePlan } from '../../db'
import type { Block, PlanMeta } from '../../types'
import { todayStr } from '../../lib/time'
import { ensureExpanded, makeOccurrence } from './expand'
import { syncNotifications } from '../notify/scheduler'

/**
 * 手动新增一条日程：既写 block 模板，也立刻生成当天的一次执行记录。
 * 快速输入框和「记一条」面板共用这里，避免两套逻辑走偏。
 */
export async function createManualOccurrence(input: {
  title: string
  date: string
  start: string
  duration: number
  scene?: Block['scene']
}) {
  let plan = (await getActivePlan()) as PlanMeta | undefined
  if (!plan) {
    const now = Date.now()
    plan = {
      id: `plan_${now}`,
      name: '我的计划',
      version: 1,
      start: todayStr(),
      days: 90,
      importedAt: now,
      rawJson: '',
      archived: 0,
    }
    await db.plans.put(plan)
  }

  const id = `quick_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const block: Block = {
    pk: `${plan.id}::${id}`,
    planId: plan.id,
    id,
    taskType: 'dated',
    mode: 'fixed',
    title: input.title,
    scene: input.scene ?? 'self',
    protection: 'normal',
    date: input.date,
    start: input.start,
    duration: input.duration,
    timesPerDay: 1,
    priority: 3,
    remind: { before: 5, atStart: true, snooze: 10 },
    checklist: [],
  }
  await db.blocks.put(block)

  // 手动新增的事项不受导入计划的 90 天窗口限制
  const occurrence = makeOccurrence(plan, block, input.date, 1)
  await db.occurrences.put({ ...occurrence, source: 'manual', manualOverride: true })
  await ensureExpanded()
  await syncNotifications()
  return occurrence
}
