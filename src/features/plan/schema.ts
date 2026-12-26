import type { Block, BlockMode, ImportIssue, Protection, Scene, TaskType } from '../../types'
import { addDaysStr, isoWeekday, minutesOfDay, parseYmd } from '../../lib/time'

const ID_RE = /^[a-z0-9_]+$/
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export type BlockDraft = Omit<Block, 'pk' | 'planId'>

export interface PlanDraft {
  name: string
  version: number
  start: string
  days: number
}

export interface NormalizedPlan {
  meta: PlanDraft
  blocks: BlockDraft[]
}

export interface ValidateResult {
  plan?: NormalizedPlan
  issues: ImportIssue[]
}

const isTime = (v: unknown): v is string => typeof v === 'string' && HHMM_RE.test(v)
const isDate = (v: unknown): v is string =>
  typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(parseYmd(v).getTime())
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

const SCENES: Scene[] = ['work', 'family', 'self', 'rest']
const PROTECTIONS: Protection[] = ['protected', 'normal', 'flexible']
const TASK_TYPES: TaskType[] = ['recurring', 'dated']
const MODES: BlockMode[] = ['fixed', 'flexible']

/** 校验并规范化外部 AI 生成的计划 JSON。错误必须能定位到 block 与字段。 */
export function validatePlanJson(text: string): ValidateResult {
  const issues: ImportIssue[] = []

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return {
      issues: [{ message: `JSON 解析失败：${(e as Error).message}（检查是否有中文引号或多余逗号）`, level: 'error' }],
    }
  }

  if (!raw || typeof raw !== 'object') {
    return { issues: [{ message: '根节点必须是一个对象', level: 'error' }] }
  }

  const root = raw as Record<string, unknown>
  const metaRaw = root.plan as Record<string, unknown> | undefined
  if (!metaRaw || typeof metaRaw !== 'object') {
    return { issues: [{ message: '缺少 plan 字段', level: 'error' }] }
  }

  const name = typeof metaRaw.name === 'string' ? metaRaw.name.trim() : ''
  if (!name) issues.push({ field: 'plan.name', message: 'plan.name 不能为空', level: 'error' })

  const version = metaRaw.version
  if (!isInt(version) || version < 1) {
    issues.push({ field: 'plan.version', message: 'plan.version 必须是 ≥1 的整数', level: 'error' })
  }

  const start = metaRaw.start
  if (!isDate(start)) {
    issues.push({ field: 'plan.start', message: 'plan.start 必须是 YYYY-MM-DD 格式的合法日期', level: 'error' })
  }

  const days = metaRaw.days
  if (!isInt(days) || days < 1 || days > 366) {
    issues.push({ field: 'plan.days', message: 'plan.days 必须是 1–366 的整数', level: 'error' })
  }

  const blocksRaw = root.blocks
  if (!Array.isArray(blocksRaw) || blocksRaw.length === 0) {
    issues.push({ field: 'blocks', message: 'blocks 必须是非空数组', level: 'error' })
    return { issues }
  }

  const blocks: BlockDraft[] = []
  const seenIds = new Set<string>()

  blocksRaw.forEach((item, index) => {
    const where = `第 ${index + 1} 个任务`
    if (!item || typeof item !== 'object') {
      issues.push({ field: `blocks[${index}]`, message: `${where} 不是对象`, level: 'error' })
      return
    }
    const b = item as Record<string, unknown>
    const id = typeof b.id === 'string' ? b.id : ''
    const tag = id ? `任务 ${id}` : where
    const err = (field: string, message: string) =>
      issues.push({ blockId: id || undefined, field, message: `${tag}：${message}`, level: 'error' })

    if (!ID_RE.test(id)) {
      err('id', 'id 只能包含小写字母、数字和下划线')
    } else if (seenIds.has(id)) {
      err('id', 'id 重复，同一计划内必须唯一')
    } else {
      seenIds.add(id)
    }

    const taskType = b.taskType as TaskType
    if (!TASK_TYPES.includes(taskType)) err('taskType', 'taskType 必须是 recurring 或 dated')

    const mode = b.mode as BlockMode
    if (!MODES.includes(mode)) err('mode', 'mode 必须是 fixed 或 flexible')

    const title = typeof b.title === 'string' ? b.title.trim() : ''
    if (!title) err('title', 'title 不能为空')
    else if (title.length > 12) err('title', 'title 超过 12 字')

    const scene = (b.scene ?? 'self') as Scene
    if (!SCENES.includes(scene)) err('scene', 'scene 必须是 work/family/self/rest')

    const protection = (b.protection ?? 'normal') as Protection
    if (!PROTECTIONS.includes(protection)) err('protection', 'protection 必须是 protected/normal/flexible')

    const duration = b.duration
    if (!isInt(duration) || duration < 5 || duration > 480) {
      err('duration', 'duration 必须是 5–480 的整数（分钟）')
    }

    let weekdays: number[] | undefined
    if (taskType === 'recurring') {
      if (!Array.isArray(b.weekdays) || b.weekdays.length === 0) {
        err('weekdays', '周期任务必须提供非空的 weekdays')
      } else if (!b.weekdays.every((d) => isInt(d) && d >= 1 && d <= 7)) {
        err('weekdays', 'weekdays 只能是 1–7 的整数')
      } else {
        weekdays = Array.from(new Set(b.weekdays as number[])).sort((x, y) => x - y)
      }
    }

    let date: string | undefined
    if (taskType === 'dated') {
      if (!isDate(b.date)) err('date', '日期任务必须提供 YYYY-MM-DD 格式的 date')
      else date = b.date as string
    }

    let startTime: string | undefined
    let window: { from: string; to: string } | undefined
    if (mode === 'fixed') {
      if (!isTime(b.start)) err('start', '固定时刻任务必须提供 HH:mm 格式的 start')
      else startTime = b.start as string
    } else {
      const w = b.window as Record<string, unknown> | undefined
      if (!w || !isTime(w.from) || !isTime(w.to)) {
        err('window', '弹性任务必须提供 {from,to} 且为 HH:mm')
      } else if (minutesOfDay(w.to as string) - minutesOfDay(w.from as string) < (duration as number)) {
        err(
          'window',
          `时间窗只有 ${minutesOfDay(w.to as string) - minutesOfDay(w.from as string)} 分钟，短于 duration ${String(duration)} 分钟`,
        )
      } else {
        window = { from: w.from as string, to: w.to as string }
      }
    }

    const timesPerDay = mode === 'flexible' ? (isInt(b.timesPerDay) ? (b.timesPerDay as number) : 1) : 1
    if (timesPerDay < 1 || timesPerDay > 5) err('timesPerDay', 'timesPerDay 必须是 1–5')

    const priority = isInt(b.priority) ? (b.priority as number) : 3
    if (priority < 1 || priority > 5) err('priority', 'priority 必须是 1–5')

    const remindRaw = (b.remind ?? {}) as Record<string, unknown>
    const remind = {
      before: isInt(remindRaw.before) ? (remindRaw.before as number) : 5,
      atStart: typeof remindRaw.atStart === 'boolean' ? remindRaw.atStart : true,
      snooze: isInt(remindRaw.snooze) ? (remindRaw.snooze as number) : 10,
    }

    blocks.push({
      id,
      taskType,
      mode,
      title,
      scene,
      protection,
      weekdays,
      date,
      start: startTime,
      window,
      duration: duration as number,
      timesPerDay,
      priority,
      remind,
      checklist: Array.isArray(b.checklist) ? (b.checklist as string[]) : [],
    })
  })

  const hasError = issues.some((i) => i.level === 'error')
  if (hasError) return { issues }

  const plan: NormalizedPlan = {
    meta: { name, version: version as number, start: start as string, days: days as number },
    blocks,
  }

  detectOverlaps(plan, issues)

  return { plan, issues }
}

/** 展开到具体日期上检测固定时刻任务的冲突，每条冲突只报一次 */
function detectOverlaps(plan: NormalizedPlan, issues: ImportIssue[]) {
  const reported = new Set<string>()

  for (let i = 0; i < plan.meta.days; i++) {
    const date = addDaysStr(plan.meta.start, i)
    const weekday = isoWeekday(date)
    const items: { id: string; from: number; to: number }[] = []

    for (const b of plan.blocks) {
      if (b.mode !== 'fixed' || !b.start) continue
      const hit =
        b.taskType === 'dated' ? b.date === date : (b.weekdays ?? []).includes(weekday)
      if (!hit) continue
      const from = minutesOfDay(b.start)
      items.push({ id: b.id, from, to: from + b.duration })
    }

    items.sort((a, b) => a.from - b.from)
    for (let k = 1; k < items.length; k++) {
      const prev = items[k - 1]
      const cur = items[k]
      if (cur.from >= prev.to) continue
      const key = [prev.id, cur.id].sort().join('|')
      if (reported.has(key)) continue
      reported.add(key)
      issues.push({
        blockId: cur.id,
        field: 'start',
        level: 'conflict',
        message: `${date.slice(5)} 的 ${cur.id} 与 ${prev.id} 时间重叠，导入后需手动取舍`,
      })
    }
  }
}
