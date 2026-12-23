import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { db, getActivePlan, getBlocksOfPlan, getSettings } from '../../db'
import type { Block, Occurrence, ScheduledNotif, Settings } from '../../types'
import { addDaysStr, at, todayStr } from '../../lib/time'
import { notificationId } from './ids'

const CHANNEL_ID = 'plan'
const HORIZON_HOURS = 48
const TIME_TOLERANCE_MS = 1000

export interface NotifPayload extends ScheduledNotif {
  title: string
  body: string
}

export function buildDesired(params: {
  now: Date
  occurrences: Occurrence[]
  blocks: Map<string, Block>
  settings: Settings
}): NotifPayload[] {
  const { now, occurrences, blocks, settings } = params
  const nowMs = now.getTime()
  const limit = nowMs + HORIZON_HOURS * 3600000
  const out: NotifPayload[] = []
  const seen = new Set<number>()

  const push = (occ: Occurrence, slot: 0 | 1 | 2 | 3, atMs: number, title: string, body: string) => {
    if (!Number.isFinite(atMs) || atMs <= nowMs || atMs > limit) return
    const id = notificationId(occ.id, slot)
    if (seen.has(id)) return
    seen.add(id)
    out.push({ id, occurrenceId: occ.id, slot, at: atMs, title, body })
  }

  for (const occ of occurrences) {
    if (occ.status !== 'pending') continue
    const block = blocks.get(occ.blockId)
    if (!block) continue

    if (block.mode === 'fixed' && occ.startAt) {
      const startMs = new Date(occ.startAt).getTime()
      if (!Number.isFinite(startMs)) continue
      const before = block.remind.before ?? 5
      if (before > 0) {
        push(occ, 0, startMs - before * 60000, `还有 ${before} 分钟：${block.title}`, '先准备一下，别手忙脚乱')
      }
      if (block.remind.atStart !== false) {
        push(occ, 1, startMs, block.title, `现在开始，计划 ${block.duration} 分钟`)
      }
      continue
    }

    if (block.mode === 'flexible' && block.window) {
      const from = at(occ.date, block.window.from).getTime()
      const to = at(occ.date, block.window.to).getTime()
      push(occ, 2, from + 2 * 60000, `今天找个空档：${block.title}`, `窗口 ${block.window.from}–${block.window.to}，需要 ${block.duration} 分钟`)
      if (settings.remindBeforeWindowEnd) {
        push(occ, 3, to - 60 * 60000, `窗口还剩 1 小时：${block.title}`, '还没安排的话，现在补上')
      }
    }
  }

  return out
}

async function ensureChannel() {
  if (!Capacitor.isNativePlatform()) return
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: '计划提醒',
      description: '到点提醒你该做什么',
      importance: 5,
      visibility: 1,
      vibration: true,
    })
  } catch {
    // 通道已存在或平台不支持，忽略
  }
}

async function cancelRows(rows: ScheduledNotif[]): Promise<number> {
  if (rows.length === 0) return 0
  await LocalNotifications.cancel({ notifications: rows.map((row) => ({ id: row.id })) })
  await db.scheduledNotifs.bulkDelete(rows.map((row) => row.id))
  return rows.length
}

/**
 * 增量同步提醒：
 * - 只处理当前生效计划，避免归档计划的旧任务误触发；
 * - 同一任务改时间后，取消旧排程并按新时间重排；
 * - 尽量与 Android 实际待处理通知核对，修复系统清理后本地记录仍在的问题；
 * - 不清空全部通知，避免误杀测试提醒或其他通知。
 */
export async function syncNotifications(): Promise<{
  added: number
  removed: number
  skipped: boolean
}> {
  if (!Capacitor.isNativePlatform()) return { added: 0, removed: 0, skipped: true }

  const current = await db.scheduledNotifs.toArray()
  const plan = await getActivePlan()

  if (!plan) {
    try {
      const removed = await cancelRows(current)
      return { added: 0, removed, skipped: false }
    } catch (e) {
      console.warn('清理旧计划通知失败', e)
      return { added: 0, removed: 0, skipped: true }
    }
  }

  try {
    const permission = await LocalNotifications.checkPermissions()
    if (permission.display !== 'granted') {
      return { added: 0, removed: 0, skipped: true }
    }
  } catch (e) {
    console.warn('检查通知权限失败', e)
    return { added: 0, removed: 0, skipped: true }
  }

  const blocks = new Map((await getBlocksOfPlan(plan.id)).map((block) => [block.id, block]))
  const settings = await getSettings()
  const today = todayStr()
  const occurrences = (await db.occurrences
    .where('date')
    .between(addDaysStr(today, -1), addDaysStr(today, 2), true, true)
    .filter((occ) => occ.planId === plan.id && occ.status === 'pending')
    .toArray())

  const desired = buildDesired({ now: new Date(), occurrences, blocks, settings })
  const desiredById = new Map(desired.map((item) => [item.id, item]))
  const currentById = new Map(current.map((item) => [item.id, item]))

  let pendingIds: Set<number> | undefined
  try {
    const pending = await LocalNotifications.getPending()
    pendingIds = new Set(pending.notifications.map((item) => item.id))
  } catch (e) {
    // Older plugin builds may not expose pending notifications; DB reconciliation still works.
    console.warn('读取系统待处理通知失败，改用本地排程记录', e)
  }

  const toCancel = current.filter((item) => {
    const wanted = desiredById.get(item.id)
    return !wanted || Math.abs(wanted.at - item.at) > TIME_TOLERANCE_MS
  })

  let removed = 0
  const cancelFailedIds = new Set<number>()
  if (toCancel.length > 0) {
    try {
      removed += await cancelRows(toCancel)
    } catch (e) {
      console.warn('取消旧通知失败', e)
      toCancel.forEach((item) => cancelFailedIds.add(item.id))
    }
  }

  const toAdd = desired.filter((item) => {
    const existing = currentById.get(item.id)
    const needsNewTime = !existing || Math.abs(existing.at - item.at) > TIME_TOLERANCE_MS
    const missingFromSystem = pendingIds ? !pendingIds.has(item.id) : false
    return !cancelFailedIds.has(item.id) && (needsNewTime || missingFromSystem)
  })

  let added = 0
  if (toAdd.length > 0) {
    try {
      await ensureChannel()
      await LocalNotifications.schedule({
        notifications: toAdd.map((item) => ({
          id: item.id,
          title: item.title,
          body: item.body,
          channelId: CHANNEL_ID,
          schedule: { at: new Date(item.at), allowWhileIdle: true },
          extra: { occurrenceId: item.occurrenceId },
        })),
      })
      await db.scheduledNotifs.bulkPut(
        toAdd.map(({ id, occurrenceId, slot, at: scheduledAt }) => ({
          id,
          occurrenceId,
          slot,
          at: scheduledAt,
        })),
      )
      const successfulIds = new Set(toAdd.map((item) => item.occurrenceId))
      const successful = occurrences.filter((occ) => successfulIds.has(occ.id))
      if (successful.length > 0) {
        await db.occurrences.bulkPut(successful.map((occ) => ({ ...occ, scheduleStatus: 'ok' as const })))
      }
      added = toAdd.length
    } catch (e) {
      console.warn('排程通知失败', e)
      const ids = new Set(toAdd.map((item) => item.occurrenceId))
      const failed = occurrences.filter((occ) => ids.has(occ.id))
      await db.occurrences.bulkPut(failed.map((occ) => ({ ...occ, scheduleStatus: 'failed' as const })))
    }
  }

  return { added, removed, skipped: false }
}

/** 取消某个实例的所有通知（完成任务、跳过、改期时调用） */
export async function cancelOccurrenceNotifications(occurrenceId: string): Promise<void> {
  const rows = await db.scheduledNotifs.where('occurrenceId').equals(occurrenceId).toArray()
  if (rows.length === 0) return
  if (Capacitor.isNativePlatform()) {
    try {
      await LocalNotifications.cancel({ notifications: rows.map((row) => ({ id: row.id })) })
    } catch (e) {
      console.warn('取消通知失败', e)
    }
  }
  await db.scheduledNotifs.bulkDelete(rows.map((row) => row.id))
}
