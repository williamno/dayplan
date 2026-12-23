import { db, getActivePlan, getBlocksOfPlan } from '../../db'
import type { Block, Occurrence, PlanMeta } from '../../types'
import { addDaysStr, at, isoWeekday, todayStr } from '../../lib/time'

/** 只向前展开 14 天，改模板时影响面小 */
export const EXPAND_DAYS = 14

/** 实例 id 必须稳定：dated 不含日期，否则改期会被识别为「删一条 + 加一条」 */
export function occurrenceId(block: Block, date: string, seq: number): string {
  return block.taskType === 'dated' ? `${block.id}_s${seq}` : `${block.id}_${date}_s${seq}`
}

export function makeOccurrence(
  plan: Pick<PlanMeta, 'id' | 'version'>,
  block: Block,
  date: string,
  seq: number,
): Occurrence {
  const base: Occurrence = {
    id: occurrenceId(block, date, seq),
    planId: plan.id,
    version: plan.version,
    blockId: block.id,
    date,
    seq,
    status: 'pending',
    source: 'auto',
    manualOverride: false,
    recommendCount: 0,
  }

  if (block.mode === 'fixed' && block.start) {
    const startAt = at(date, block.start)
    const endAt = new Date(startAt.getTime() + block.duration * 60000)
    return { ...base, startAt: startAt.toISOString(), endAt: endAt.toISOString() }
  }

  return {
    ...base,
    windowFrom: block.window?.from,
    windowTo: block.window?.to,
  }
}

/** 某一天、某个模板是否应该出现 */
function hitsDate(block: Block, date: string): boolean {
  if (block.taskType === 'dated') return block.date === date
  return (block.weekdays ?? []).includes(isoWeekday(date))
}

export interface PlannedDay {
  date: string
  block: Block
  seq: number
}

/** 纯计算：区间内应存在哪些实例（不查库） */
export function planRange(blocks: Block[], start: string, days: number): PlannedDay[] {
  const out: PlannedDay[] = []
  for (let i = 0; i < days; i++) {
    const date = addDaysStr(start, i)
    for (const block of blocks) {
      if (!hitsDate(block, date)) continue
      for (let seq = 1; seq <= block.timesPerDay; seq++) out.push({ date, block, seq })
    }
  }
  return out
}

/**
 * 幂等展开：已存在的实例一律跳过，绝不覆盖用户改动。
 * 返回新增条数。
 */
export async function ensureExpanded(days = EXPAND_DAYS): Promise<number> {
  const plan = await getActivePlan()
  if (!plan) return 0

  const blocks = await getBlocksOfPlan(plan.id)
  if (blocks.length === 0) return 0

  const planEnd = addDaysStr(plan.start, plan.days - 1)
  const today = todayStr()

  // 日历是全年事务日历，不受90天计划起止日期限制。
  // 周期模板仅在计划有效期内展开；单次 dated 任务可安排在任意日期。
  let cursor = today
  let added = 0

  for (let i = 0; i < days; i++) {
    const date = cursor
    for (const block of blocks) {
      if (block.taskType === 'recurring' && (date < plan.start || date > planEnd)) continue
      if (!hitsDate(block, date)) continue
      for (let seq = 1; seq <= block.timesPerDay; seq++) {
        const id = occurrenceId(block, date, seq)
        const exists = await db.occurrences.get(id)
        if (exists) continue
        await db.occurrences.add(makeOccurrence(plan, block, date, seq))
        added++
      }
    }
    cursor = addDaysStr(cursor, 1)
  }

  return added
}

/** 把昨天及更早、仍未处理且已过时刻的实例标记为过期 */
export async function expirePastOccurrences(): Promise<number> {
  const today = todayStr()
  const yesterday = addDaysStr(today, -1)
  const stale = await db.occurrences
    .where('date')
    .belowOrEqual(yesterday)
    .filter((o) => o.status === 'pending')
    .toArray()

  if (stale.length === 0) return 0
  await db.occurrences.bulkPut(stale.map((o) => ({ ...o, status: 'expired' as const })))
  return stale.length
}
