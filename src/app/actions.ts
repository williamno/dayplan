import { db } from '../db'
import type { Block, Occurrence } from '../types'
import { at, todayStr, addDaysStr } from '../lib/time'
import { cancelOccurrenceNotifications, syncNotifications } from '../features/notify/scheduler'
import { occurrenceId } from '../features/plan/expand'

export async function completeOccurrence(occ: Occurrence): Promise<void> {
  const now = new Date().toISOString()
  await db.occurrences.put({
    ...occ,
    // 未落位的弹性任务直接完成时，用当前时刻回填，避免时间轴出现空洞
    startAt: occ.startAt ?? now,
    endAt: occ.endAt ?? now,
    status: 'done',
    doneAt: Date.now(),
  })
  await cancelOccurrenceNotifications(occ.id)
  await syncNotifications()
}

export async function skipOccurrence(occ: Occurrence, reason: string): Promise<void> {
  await db.occurrences.put({ ...occ, status: 'skipped', skipReason: reason })
  await cancelOccurrenceNotifications(occ.id)
  await syncNotifications()
}

export async function uncompleteOccurrence(occ: Occurrence): Promise<void> {
  await db.occurrences.put({ ...occ, status: 'pending', doneAt: undefined })
  await syncNotifications()
}

/** 原地改时间，不产生新实例。duration 传入时一并覆盖本次时长。 */
export async function rescheduleOccurrence(
  occ: Occurrence,
  block: Block,
  startHHmm: string,
  duration?: number,
): Promise<void> {
  const start = at(occ.date, startHHmm)
  const mins = duration && duration > 0 ? duration : block.duration
  const end = new Date(start.getTime() + mins * 60000)
  await db.occurrences.put({
    ...occ,
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    manualOverride: true,
    source: 'manual',
  })
  await syncNotifications()
}

/** 延至明天：原实例留痕，新实例用独立 id 避免与 dated 任务撞号 */
export async function deferToTomorrow(occ: Occurrence): Promise<void> {
  const tomorrow = addDaysStr(occ.date, 1)
  await db.occurrences.put({ ...occ, status: 'deferred' })
  await cancelOccurrenceNotifications(occ.id)
  await db.occurrences.put({
    ...occ,
    id: `${occ.id}__defer_${Date.now()}`,
    date: tomorrow,
    status: 'pending',
    doneAt: undefined,
    parentOccurrenceId: occ.id,
    manualOverride: true,
    source: 'manual',
    recommendCount: 0,
    lastRecommendAt: undefined,
  })
  await syncNotifications()
}

/** 恢复计划值：撤销手动改动，重新跟随模板 */
export async function restoreToPlan(occ: Occurrence, block: Block): Promise<void> {
  const base: Occurrence = {
    ...occ,
    manualOverride: false,
    source: 'auto',
    recommendCount: 0,
    lastRecommendAt: undefined,
  }
  if (block.mode === 'fixed' && block.start) {
    const start = at(occ.date, block.start)
    await db.occurrences.put({
      ...base,
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + block.duration * 60000).toISOString(),
    })
  } else {
    await db.occurrences.put({ ...base, startAt: undefined, endAt: undefined })
  }
  await syncNotifications()
}

/** 接受空档推荐：把弹性任务落到具体时间，占住这个空档 */
export async function acceptRecommendation(
  occ: Occurrence,
  block: Block,
  startAt: Date,
): Promise<void> {
  const end = new Date(startAt.getTime() + block.duration * 60000)
  await db.occurrences.put({
    ...occ,
    startAt: startAt.toISOString(),
    endAt: end.toISOString(),
    manualOverride: true,
    source: 'manual',
    recommendCount: occ.recommendCount + 1,
    lastRecommendAt: Date.now(),
  })
  await syncNotifications()
}

/** 记一次「已推荐」，用于限频 */
export async function markRecommended(occ: Occurrence): Promise<void> {
  await db.occurrences.put({
    ...occ,
    recommendCount: occ.recommendCount + 1,
    lastRecommendAt: Date.now(),
  })
}

/** 今天不再推荐这一条：把次数直接打满 */
export async function suppressRecommendation(occ: Occurrence): Promise<void> {
  await db.occurrences.put({
    ...occ,
    recommendCount: 99,
    lastRecommendAt: Date.now(),
  })
}

export function newOccurrenceId(block: Block, date: string, seq: number): string {
  return occurrenceId(block, date, seq)
}

export function currentDate(): string {
  return todayStr()
}
