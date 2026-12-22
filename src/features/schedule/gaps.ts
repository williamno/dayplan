import type { Occurrence, Settings } from '../../types'
import { dayTime, minutesBetween, subtract, type Interval } from '../../lib/time'

const DAY_MS = 86400000

/** 把 "23:00–07:00" 这类可能跨天的时段展开成当天的绝对区间 */
function zone(date: string, from: string, to: string, label?: string): Interval | null {
  const dayStart = dayTime(date, '00:00')
  const dayEnd = dayStart + DAY_MS
  const f = dayTime(date, from)
  let t = dayTime(date, to)
  if (t <= f) t += DAY_MS
  const clipped = { from: Math.max(f, dayStart), to: Math.min(t, dayEnd), label }
  return clipped.to > clipped.from ? clipped : null
}

/** 当天工作窗口 */
function workWindow(date: string, settings: Settings): Interval {
  const from = dayTime(date, settings.workFrom)
  let to = dayTime(date, settings.workTo)
  if (to <= from) to += DAY_MS
  return { from, to }
}

/**
 * 空档计算：工作窗口 − 已占用 − 保护时段。
 * occs 需要包含前一天（处理跨天任务溢出）。
 */
export function computeFreeSlots(
  date: string,
  occs: Occurrence[],
  settings: Settings,
  minMinutes = 15,
): Interval[] {
  const buffer = settings.bufferMinutes * 60000

  const occupied: Interval[] = []

  for (const o of occs) {
    if (o.status !== 'pending' && o.status !== 'done') continue
    if (!o.startAt) continue
    const from = new Date(o.startAt).getTime() - buffer
    const to = new Date(o.endAt ?? o.startAt).getTime() + buffer
    occupied.push({ from, to })
  }

  for (const p of settings.protection) {
    const z = zone(date, p.from, p.to, p.label)
    if (z) occupied.push(z)
  }
  for (const p of settings.meals) {
    const z = zone(date, p.from, p.to, p.label)
    if (z) occupied.push(z)
  }

  const slots = subtract([workWindow(date, settings)], occupied)

  return slots
    .filter((s) => minutesBetween(s.from, s.to) >= minMinutes)
    .sort((a, b) => a.from - b.from)
}

/** 找能容纳 duration 分钟、且从 at 之后开始的第一个空档 */
export function findSlot(slots: Interval[], duration: number, notBefore = 0): Interval | undefined {
  return slots.find((s) => s.from >= notBefore && minutesBetween(s.from, s.to) >= duration)
}

/** 当前时刻是否落在某个时段内（支持跨天） */
export function isWithin(now: Date, date: string, from: string, to: string): boolean {
  const z = zone(date, from, to)
  if (!z) return false
  const t = now.getTime()
  return t >= z.from && t < z.to
}
