import { addDaysStr, at, isoWeekday, todayStr } from './time'

export interface QuickParsed {
  title: string
  date: string
  start: string
  duration: number
  /** 解析过程的提示，比如没识别到时间时的兜底说明 */
  notes: string[]
  /** 是否真的从文字里读到了时间 */
  hasTime: boolean
  hasDate: boolean
  hasDuration: boolean
}

const CN_DIGIT: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

/** 支持 三、十二、二十一、三十五 这类中文数字 */
export function cnToNumber(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (/^\d+$/.test(s)) return Number(s)

  const tenIndex = s.indexOf('十')
  if (tenIndex === -1) {
    if (s.length === 1 && s in CN_DIGIT) return CN_DIGIT[s]
    return null
  }
  const head = s.slice(0, tenIndex)
  const tail = s.slice(tenIndex + 1)
  const tens = head ? (CN_DIGIT[head] ?? null) : 1
  const ones = tail ? (CN_DIGIT[tail] ?? null) : 0
  if (tens === null || ones === null) return null
  return tens * 10 + ones
}

const WEEKDAY_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * 从一句中文里解析出「什么时候、做多久、做什么」。
 * 设计原则：宁可给出可预期的兜底，也不报错——用户看到预览可以再调。
 */
export function parseQuickAdd(input: string, now = new Date()): QuickParsed {
  // 先把「今晚/明早」这类口语说法展开，后面的规则就只需处理标准说法
  const normalized = input
    .trim()
    .replace(/今晚/g, '今天晚上')
    .replace(/明晚/g, '明天晚上')
    .replace(/今早|今晨/g, '今天早上')
    .replace(/明早|明晨/g, '明天早上')
    .replace(/今儿/g, '今天')
    .replace(/明儿/g, '明天')
  let rest = ` ${normalized} `
  const notes: string[] = []

  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(rest)
    if (m) rest = rest.replace(re, ' ')
    return m
  }

  // ---- 相对时间：半小时后 / 一个半小时后 / 20分钟后 ----
  let offsetAt: Date | null = null
  const offHalf = take(/((\d+|[一二两三四五六七八九十]+)\s*个?)?\s*半\s*个?\s*(?:小时|钟头)\s*(?:之)?后/)
  if (offHalf) {
    const base = offHalf[2]
      ? /^\d/.test(offHalf[2])
        ? Number(offHalf[2])
        : (cnToNumber(offHalf[2].replace(/\s/g, '')) ?? 0)
      : 0
    offsetAt = new Date(now.getTime() + (base * 60 + 30) * 60000)
  }
  const off = offHalf
    ? null
    : take(/(\d+|[一二两三四五六七八九十]+)\s*个?\s*(小时|分钟|分)\s*(?:之)?后/)
  if (off) {
    const n = /^\d/.test(off[1]) ? Number(off[1]) : cnToNumber(off[1])
    if (n !== null && n !== undefined) {
      const mins = off[2].startsWith('小时') ? Math.round(n * 60) : Math.round(n)
      offsetAt = new Date(now.getTime() + mins * 60000)
    }
  }

  // ---- 时长 ----
  let duration = 0
  // 「半小时」「一个半小时」「两个半小时」
  const hourHalf = take(/((\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*个?)?\s*半\s*个?\s*小时/)
  if (hourHalf) {
    const raw = hourHalf[2]
    const base = raw ? (/^\d/.test(raw) ? Number(raw) : (cnToNumber(raw.replace(/\s/g, '')) ?? 0)) : 0
    duration = Math.round(base * 60 + 30)
  }

  if (!duration) {
    const h = take(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*个?\s*(?:小时|钟头)/)
    if (h) {
      const n = /^\d/.test(h[1]) ? Number(h[1]) : (cnToNumber(h[1]) ?? null)
      if (n) duration = Math.round(n * 60)
    }
  }

  if (!duration) {
    const m = take(/(\d{1,3}|[一二两三四五六七八九十]+)\s*(?:分钟|分)(?!钟)/)
    if (m) {
      const n = /^\d/.test(m[1]) ? Number(m[1]) : (cnToNumber(m[1]) ?? null)
      if (n) duration = n
    }
  }

  // ---- 日期 ----
  let date: string | null = null
  const today = todayStr()

  const rel = take(/(大后天|后天|明天|今天|昨天)/)
  if (rel) {
    const map: Record<string, number> = { 昨天: -1, 今天: 0, 明天: 1, 后天: 2, 大后天: 3 }
    date = addDaysStr(today, map[rel[1]])
  }

  if (!date) {
    const wk = take(/(下+周|下+星期|本周|这周|周|星期|礼拜)\s*([一二三四五六日天])/)
    if (wk) {
      const target = WEEKDAY_MAP[wk[2]]
      if (target) {
        const prefix = wk[1]
        const thisWeekday = isoWeekday(today)
        let delta = target - thisWeekday
        if (prefix.startsWith('下')) delta += 7 * prefix.length
        if (delta < 0 && !prefix.startsWith('下')) delta += 7
        date = addDaysStr(today, delta)
      }
    }
  }

  if (!date) {
    const md = take(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/)
    if (md) {
      const y = now.getFullYear()
      const candidate = `${y}-${pad(Number(md[1]))}-${pad(Number(md[2]))}`
      date = candidate < today ? `${y + 1}-${pad(Number(md[1]))}-${pad(Number(md[2]))}` : candidate
    }
  }

  // ---- 时刻 ----
  let hour: number | null = null
  let minute = 0
  let hasTime = false

  const colon = take(/(\d{1,2})\s*[:：]\s*(\d{2})/)
  if (colon) {
    hour = Number(colon[1])
    minute = Number(colon[2])
    hasTime = true
  }

  if (hour === null) {
    const dm = take(
      /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里)?\s*(\d{1,2}|[一二两三四五六七八九十]+)\s*[点時时]\s*(半|\d{1,2}\s*分?|[一二三四五六七八九十]+\s*分?)?/,
    )
    if (dm) {
      const period = dm[1] ?? ''
      const h = /^\d/.test(dm[2]) ? Number(dm[2]) : (cnToNumber(dm[2]) ?? null)
      if (h !== null && h <= 24) {
        let hh = h
        if (period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里') {
          if (hh < 12) hh += 12
        } else if (period === '中午') {
          if (hh < 12 && hh >= 1) hh += 12
        } else if (period === '凌晨') {
          if (hh === 12) hh = 0
        } else if (!period) {
          // 没说上下午：1–6 点大概率指下午，7–12 点按字面
          if (hh >= 1 && hh <= 6) hh += 12
        }
        hour = Math.min(23, hh)
        const tail = dm[3] ?? ''
        if (tail === '半') minute = 30
        else if (tail) {
          const n = tail.replace(/\s*分$/, '')
          minute = /^\d/.test(n) ? Number(n) : (cnToNumber(n) ?? 0)
        }
        minute = Math.max(0, Math.min(59, minute))
        hasTime = true
      }
    }
  }

  let note = ''
  if (!hasTime && offsetAt) {
    hour = offsetAt.getHours()
    minute = offsetAt.getMinutes()
    hasTime = true
  }

  if (!hasTime) {
    const next = new Date(now.getTime() + 60 * 60000)
    hour = next.getHours()
    minute = 0
    note = '没读到时间，先按一小时后'
  }

  let finalDate = date ?? today
  if (!date && offsetAt) {
    finalDate = `${offsetAt.getFullYear()}-${pad(offsetAt.getMonth() + 1)}-${pad(offsetAt.getDate())}`
  }
  if (!date && !offsetAt) {
    // 没写日期但时刻已过，就落到明天
    const candidate = at(finalDate, `${pad(hour ?? 0)}:${pad(minute)}`)
    if (candidate.getTime() < now.getTime() - 60 * 1000) {
      finalDate = addDaysStr(today, 1)
      note = note ? `${note}，且已过点，算明天` : '时间已过，算明天'
    }
  }
  if (note) notes.push(note)

  if (!duration) {
    duration = 30
    notes.push('没读到时长，默认 30 分钟')
  }

  const filler = /(记得|提醒我|帮我|安排|一下|要|去|了|吧|呢|啊)/g
  let title = rest
    .replace(/[，,。.、;；!！?？~～]+/g, ' ')
    .replace(filler, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(和|跟|与|同)\s*/, '')
    .slice(0, 16)

  if (!title) title = '临时事项'

  return {
    title,
    date: finalDate,
    start: `${pad(hour ?? 0)}:${pad(minute)}`,
    duration: Math.max(5, Math.min(480, duration)),
    notes,
    hasTime,
    hasDate: !!date,
    hasDuration: duration !== 30 || /30\s*分/.test(input),
  }
}

/** 供预览展示：今天 15:30–16:00 · 30 分钟 */
export function describeParsed(p: QuickParsed): string {
  const [h, m] = p.start.split(':').map(Number)
  const total = h * 60 + m + p.duration
  const end = `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`
  const d = p.date === todayStr() ? '今天' : p.date.slice(5)
  return `${d} ${p.start}–${end} · ${p.duration} 分钟`
}

/** 用于按钮上的日期提示 */
export function shortDate(date: string): string {
  return date === todayStr() ? '今天' : date.slice(5)
}
