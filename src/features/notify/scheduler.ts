import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { db, getActivePlan, getBlocksOfPlan, getSettings } from '../../db'
import type { Block, Occurrence, ScheduledNotif, Settings } from '../../types'
import { addDaysStr, at, todayStr } from '../../lib/time'
import { notificationId } from './ids'

const CHANNEL_ID = 'plan'
const HORIZON_HOURS = 48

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
    if (atMs <= nowMs || atMs > limit) return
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

/**
 * 增量同步：只取消消失的、只新增缺失的，绝不全量清空。
 * 全量重建会误杀正在响铃的通知。
 */
export async function syncNotifications(): Promise<{
  added: number
  removed: number
  skipped: boolean
}> {
  const plan = await getActivePlan()
  if (!plan) return { added: 0, removed: 0, skipped: true }

  const blocks = new Map((await getBlocksOfPlan(plan.id)).map((b) => [b.id, b]))
  const settings = await getSettings()

  const today = todayStr()
  const occurrences = await db.occurrences
    .where('date')
    .between(addDaysStr(today, -1), addDaysStr(today, 2), true, true)
    .filter((o) => o.status === 'pending')
    .toArray()

  const desired = buildDesired({ now: new Date(), occurrences, blocks, settings })
  const current = await db.scheduledNotifs.toArray()

  const desiredIds = new Set(desired.map((d) => d.id))
  const currentIds = new Set(current.map((c) => c.id))

  const toCancel = current.filter((c) => !desiredIds.has(c.id))
  const toAdd = desired.filter((d) => !currentIds.has(d.id))

  if (!Capacitor.isNativePlatform()) {
    return { added: 0, removed: 0, skipped: true }
  }

  await ensureChannel()

  let removed = 0
  if (toCancel.length > 0) {
    try {
      await LocalNotifications.cancel({ notifications: toCancel.map((c) => ({ id: c.id })) })
      await db.scheduledNotifs.bulkDelete(toCancel.map((c) => c.id))
      removed = toCancel.length
    } catch (e) {
      console.warn('取消通知失败', e)
    }
  }

  let added = 0
  if (toAdd.length > 0) {
    try {
      await LocalNotifications.schedule({
        notifications: toAdd.map((d) => ({
          id: d.id,
          title: d.title,
          body: d.body,
          channelId: CHANNEL_ID,
          schedule: { at: new Date(d.at), allowWhileIdle: true },
          extra: { occurrenceId: d.occurrenceId },
        })),
      })
      await db.scheduledNotifs.bulkPut(toAdd.map(({ id, occurrenceId, slot, at }) => ({ id, occurrenceId, slot, at })))
      added = toAdd.length
    } catch (e) {
      console.warn('排程通知失败', e)
      const ids = new Set(toAdd.map((d) => d.occurrenceId))
      const failed = occurrences.filter((o) => ids.has(o.id))
      await db.occurrences.bulkPut(failed.map((o) => ({ ...o, scheduleStatus: 'failed' as const })))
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
      await LocalNotifications.cancel({ notifications: rows.map((r) => ({ id: r.id })) })
    } catch (e) {
      console.warn('取消通知失败', e)
    }
  }
  await db.scheduledNotifs.bulkDelete(rows.map((r) => r.id))
}
