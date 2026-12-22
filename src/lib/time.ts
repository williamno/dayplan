import { addDays, format, getISODay, parse } from 'date-fns'

/** 本地时区的 YYYY-MM-DD，绝对不要用 toISOString().slice(0,10)（那是 UTC，会差一天） */
export const ymd = (d: Date): string => format(d, 'yyyy-MM-dd')

/** 解析为当天本地 00:00 */
export const parseYmd = (s: string): Date => parse(s, 'yyyy-MM-dd', new Date())

export const addDaysStr = (s: string, n: number): string => ymd(addDays(parseYmd(s), n))

export const todayStr = (): string => ymd(new Date())

/** "2026-01-01" + "09:00" → Date（本地时区） */
export const at = (dateStr: string, hhmm: string): Date =>
  parse(`${dateStr} ${hhmm}`, 'yyyy-MM-dd HH:mm', new Date())

/** 取 Date 的 HH:mm */
export const hhmm = (d: Date): string => format(d, 'HH:mm')

/** ISO 星期：周一=1 … 周日=7 */
export const isoWeekday = (dateStr: string): number => getISODay(parseYmd(dateStr))

export const minutesOfDay = (t: string): number => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** 某天某个 HH:mm 的 epoch 毫秒 */
export const dayTime = (dateStr: string, t: string): number => at(dateStr, t).getTime()

/** 时间差（分钟） */
export const minutesBetween = (a: number, b: number): number => Math.round((b - a) / 60000)

export interface Interval {
  from: number
  to: number
  /** 可选标签，用于展示"这是用餐时段" */
  label?: string
}

export const overlaps = (a: Interval, b: Interval): boolean => a.from < b.to && b.from < a.to

/** 从 base 中剪掉 cut 区间，返回剩余片段 */
export function subtract(base: Interval[], cut: Interval[]): Interval[] {
  let result = [...base]
  for (const c of cut) {
    const next: Interval[] = []
    for (const r of result) {
      if (!overlaps(r, c)) {
        next.push(r)
        continue
      }
      if (r.from < c.from) next.push({ from: r.from, to: c.from, label: r.label })
      if (r.to > c.to) next.push({ from: c.to, to: r.to, label: r.label })
    }
    result = next
  }
  return result
}

export const fmtClock = (epoch: number): string => format(new Date(epoch), 'HH:mm')

export const fmtRange = (from: number, to: number): string =>
  `${fmtClock(from)}–${fmtClock(to)}`

export const weekdayLabel = (n: number): string =>
  ['一', '二', '三', '四', '五', '六', '日'][n - 1] ?? '?'
