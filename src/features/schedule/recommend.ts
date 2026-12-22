import type { Block, Occurrence, Settings } from '../../types'
import { computeFreeSlots } from './gaps'
import type { Interval } from '../../lib/time'
import { dayTime } from '../../lib/time'

export interface Recommendation {
  occurrence: Occurrence
  block: Block
  slot: Interval
  startAt: Date
}

/** 同一实例每天最多推荐 2 次，间隔至少 90 分钟 */
const MAX_PER_DAY = 2
const COOLDOWN_MS = 90 * 60000
/** 只建议「现在就能开始」的任务，往前提 5 分钟容错 */
const LEAD_MS = 5 * 60000

export function isQuiet(now: Date, settings: Settings): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes()
  const from = toMinutes(settings.quietFrom)
  const to = toMinutes(settings.quietTo)
  return from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to
}

function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/**
 * 挑选一条「现在就该做」的弹性任务。
 * 关键约束：同一时刻最多一条；同一空档不会被重复推荐。
 */
export function pickRecommendation(params: {
  now: Date
  date: string
  occurrences: Occurrence[]
  blocks: Map<string, Block>
  settings: Settings
}): Recommendation | null {
  const { now, date, occurrences, blocks, settings } = params
  const nowMs = now.getTime()

  if (settings.recommendationPausedUntil > nowMs) return null
  if (isQuiet(now, settings)) return null

  // 容错：网页预览时 occurrences 可能只含当天与前一天
  const slots = computeFreeSlots(date, occurrences, settings)
  if (slots.length === 0) return null

  const candidates: { occ: Occurrence; block: Block; slot: Interval }[] = []

  for (const occ of occurrences) {
    if (occ.status !== 'pending') continue
    if (occ.startAt) continue // 已落位的不再推荐
    if (occ.date !== date) continue

    const block = blocks.get(occ.blockId)
    if (!block || block.mode !== 'flexible' || !block.window) continue

    const from = dayTime(date, block.window.from)
    const to = dayTime(date, block.window.to)
    // 窗口必须覆盖「现在 + 5 分钟」
    if (from > nowMs + LEAD_MS) continue
    if (to <= nowMs + LEAD_MS) continue

    if (occ.recommendCount >= MAX_PER_DAY) continue
    if (occ.lastRecommendAt && nowMs - occ.lastRecommendAt < COOLDOWN_MS) continue

    const duration = block.duration * 60000
    const slot = slots.find(
      (s) => s.from <= nowMs + LEAD_MS && s.to >= nowMs + duration,
    )
    if (!slot) continue

    candidates.push({ occ, block, slot })
  }

  if (candidates.length === 0) return null

  candidates.sort((a, b) => {
    if (a.block.priority !== b.block.priority) return a.block.priority - b.block.priority
    const aw = dayTime(date, a.block.window!.to)
    const bw = dayTime(date, b.block.window!.to)
    return aw - bw
  })

  const best = candidates[0]
  return {
    occurrence: best.occ,
    block: best.block,
    slot: best.slot,
    startAt: new Date(nowMs),
  }
}
