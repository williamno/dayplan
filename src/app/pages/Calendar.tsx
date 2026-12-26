import { useEffect, useMemo, useState } from 'react'
import { db, getActivePlan, getBlocksOfPlan } from '../../db'
import type { Block, Occurrence, PlanMeta } from '../../types'
import { addDaysStr, isoWeekday, todayStr, weekdayLabel } from '../../lib/time'
import { planRange } from '../../features/plan/expand'
import { Button, Card } from '../ui'
import { DayTimeline, SCENE_COLOR, SCENE_LABEL } from './Today'

type Level = 'month' | 'week' | 'day'

const PX = 0.85
const DAY_FROM = 6 * 60
const DAY_TO = 24 * 60
const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日']

const mondayOf = (date: string) => addDaysStr(date, -(isoWeekday(date) - 1))
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`
const minutesOf = (iso?: string) => {
  if (!iso) return 0
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

export function CalendarPage({
  refreshKey,
  onOpenDay,
}: {
  refreshKey: number
  onOpenDay: (date: string) => void
}) {
  const [plan, setPlan] = useState<PlanMeta | undefined>()
  const [blocks, setBlocks] = useState<Block[]>([])
  const [level, setLevel] = useState<Level>('month')
  const [anchor, setAnchor] = useState(() => todayStr())
  const [occs, setOccs] = useState<Occurrence[]>([])

  useEffect(() => {
    void (async () => {
      const p = await getActivePlan()
      setPlan(p)
      setBlocks(p ? await getBlocksOfPlan(p.id) : [])
    })()
  }, [refreshKey])

  // 计划还没开始时直接停在首日，免得打开全是空白
  useEffect(() => {
    const t = todayStr()
    if (plan && plan.start > t) setAnchor(plan.start)
  }, [plan])

  const range = useMemo(() => {
    if (level === 'day') return { from: anchor, to: anchor }
    if (level === 'week') {
      const mon = mondayOf(anchor)
      return { from: mon, to: addDaysStr(mon, 6) }
    }
    const first = `${anchor.slice(0, 7)}-01`
    const dim = new Date(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0).getDate()
    return { from: first, to: `${anchor.slice(0, 7)}-${String(dim).padStart(2, '0')}` }
  }, [level, anchor])

  useEffect(() => {
    void (async () => {
      if (!plan) {
        setOccs([])
        return
      }
      const list = await db.occurrences
        .where('date')
        .between(range.from, range.to, true, true)
        .and((o) => o.planId === plan.id)
        .toArray()
      setOccs(list)
    })()
  }, [plan, range.from, range.to])

  const blockMap = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks])
  const planEnd = plan ? addDaysStr(plan.start, plan.days - 1) : ''
  const today = todayStr()

  /** 每天：总条数、已完成、涉及场景（用于月历上的细条） */
  const days = useMemo(() => {
    const map = new Map<string, { total: number; done: number; scenes: string[] }>()
    if (!plan) return map

    const span =
      level === 'week'
        ? 7
        : level === 'day'
          ? 1
          : new Date(Number(range.from.slice(0, 4)), Number(range.from.slice(5, 7)), 0).getDate()
    for (const p of planRange(blocks, range.from, span)) {
      if (p.date < plan.start || p.date > planEnd) continue
      const c = map.get(p.date) ?? { total: 0, done: 0, scenes: [] }
      c.total += 1
      if (c.scenes.length < 3 && !c.scenes.includes(p.block.scene)) c.scenes.push(p.block.scene)
      map.set(p.date, c)
    }

    const seen = new Set<string>()
    for (const o of occs) {
      if (o.status === 'deferred') continue
      const c = map.get(o.date) ?? { total: 0, done: 0, scenes: [] }
      if (!seen.has(o.date)) {
        c.total = 0
        c.scenes = []
        seen.add(o.date)
      }
      const b = blockMap.get(o.blockId)
      if (b && c.scenes.length < 3 && !c.scenes.includes(b.scene)) c.scenes.push(b.scene)
      c.total += 1
      if (o.status === 'done') c.done += 1
      map.set(o.date, c)
    }
    return map
  }, [plan, blocks, occs, range.from, planEnd, blockMap, level])

  const shift = (n: number) => {
    if (level === 'month') {
      const d = new Date(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1 + n, 1)
      setAnchor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`)
    } else if (level === 'week') {
      setAnchor(addDaysStr(anchor, n * 7))
    } else {
      setAnchor(addDaysStr(anchor, n))
    }
  }

  const title =
    level === 'month'
      ? `${anchor.slice(0, 4)} 年 ${Number(anchor.slice(5, 7))} 月`
      : level === 'week'
        ? `${md(range.from)} – ${md(range.to)}`
        : `${Number(anchor.slice(5, 7))} 月 ${Number(anchor.slice(8))} 日 周${weekdayLabel(isoWeekday(anchor))}`

  const monthDone = Array.from(days.values()).reduce((s, c) => s + c.done, 0)
  const monthTotal = Array.from(days.values()).reduce((s, c) => s + c.total, 0)

  return (
    <div className="px-3 pt-3 lg:px-6">
      <header className="safe-top mb-3 flex items-start justify-between gap-2 px-1">
        <div className="min-w-0">
          <div className="num text-[22px] font-semibold leading-none tracking-tight">{title}</div>
          <div className="mt-1.5 truncate text-[11px] text-[var(--muted)]">
            {plan
              ? level === 'month'
                ? `${plan.name} · 本月 ${monthDone}/${monthTotal}`
                : level === 'week'
                  ? `本周 ${Array.from(days.values())
                      .filter((c) => c.done > 0 || c.total > 0)
                      .reduce((s, c) => s + c.done, 0)} 条已完成`
                  : '点任意任务跳去今日页操作'
              : '还没有计划'}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            className="h-8 w-8 rounded-full border border-[var(--line)] bg-white text-[13px] text-neutral-500"
            onClick={() => shift(-1)}
          >
            ‹
          </button>
          <button
            className="h-8 rounded-full border border-[var(--line)] bg-white px-2.5 text-[12px] text-neutral-600"
            onClick={() => setAnchor(today)}
          >
            今天
          </button>
          <button
            className="h-8 w-8 rounded-full border border-[var(--line)] bg-white text-[13px] text-neutral-500"
            onClick={() => shift(1)}
          >
            ›
          </button>
        </div>
      </header>

      <div className="mb-3 px-1">
        <div className="seg">
          {(
            [
              ['month', '月'],
              ['week', '周'],
              ['day', '日'],
            ] as [Level, string][]
          ).map(([k, label]) => (
            <button key={k} data-on={level === k ? '1' : '0'} onClick={() => setLevel(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {level === 'month' && (
        <MonthView
          range={range}
          days={days}
          today={today}
          onPick={(d) => {
            setAnchor(d)
            setLevel('week')
          }}
        />
      )}

      {level === 'week' && (
        <WeekView
          from={range.from}
          anchor={anchor}
          occs={occs}
          blockMap={blockMap}
          today={today}
          onPickDay={(d) => {
            setAnchor(d)
            setLevel('day')
          }}
        />
      )}

      {level === 'day' && (
        <DayView date={anchor} occs={occs} blockMap={blockMap} onOpenDay={onOpenDay} />
      )}

      {level === 'month' && (
        <div className="mb-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[10px] text-[var(--faint)]">
          <Legend cls="bg-[var(--work)]" text="工作" />
          <Legend cls="bg-[var(--family)]" text="家庭" />
          <Legend cls="bg-[var(--self)]" text="自我" />
          <Legend cls="bg-[var(--rest)]" text="休息" />
        </div>
      )}
    </div>
  )
}

function Legend({ cls, text }: { cls: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`h-[3px] w-4 rounded-full ${cls}`} />
      {text}
    </span>
  )
}

function MonthView({
  range,
  days,
  today,
  onPick,
}: {
  range: { from: string; to: string }
  days: Map<string, { total: number; done: number; scenes: string[] }>
  today: string
  onPick: (date: string) => void
}) {
  const month = range.from.slice(0, 7)
  const dim = Number(range.to.slice(8))
  const leading = isoWeekday(range.from) - 1

  return (
    <Card className="p-2">
      <div className="mb-1 grid grid-cols-7">
        {WEEK_CN.map((w) => (
          <div key={w} className="py-1 text-center text-[10px] text-[var(--faint)]">
            {w}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1">
        {Array.from({ length: leading }, (_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {Array.from({ length: dim }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`
          const cell = days.get(date)
          const total = cell?.total ?? 0
          const done = cell?.done ?? 0
          const isToday = date === today
          const allDone = total > 0 && done === total

          return (
            <button
              key={date}
              onClick={() => onPick(date)}
              className="group flex h-[58px] flex-col items-center rounded-[10px] pt-1.5 transition active:bg-[var(--line-soft)]"
            >
              <span
                className={`num flex h-[22px] w-[22px] items-center justify-center rounded-full text-[12px] leading-none ${
                  isToday
                    ? 'bg-[var(--brand)] font-semibold text-white'
                    : total > 0
                      ? 'text-neutral-900'
                      : 'text-neutral-300'
                }`}
              >
                {i + 1}
              </span>
              <span className="mt-1 flex w-full flex-col items-center gap-[2px] px-1.5">
                {(cell?.scenes ?? []).slice(0, 3).map((s, k) => (
                  <span key={k} className={`h-[3px] w-full rounded-full ${SCENE_COLOR[s]}`} />
                ))}
              </span>
              {total > 0 && (
                <span
                  className={`num mt-auto pb-1 text-[9px] leading-none ${
                    allDone ? 'text-[var(--brand)]' : 'text-[var(--faint)]'
                  }`}
                >
                  {done}/{total}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </Card>
  )
}

function WeekView({
  from,
  anchor,
  occs,
  blockMap,
  today,
  onPickDay,
}: {
  from: string
  anchor: string
  occs: Occurrence[]
  blockMap: Map<string, Block>
  today: string
  onPickDay: (date: string) => void
}) {
  const dates = Array.from({ length: 7 }, (_, i) => addDaysStr(from, i))
  const height = (DAY_TO - DAY_FROM) * PX
  const hours: number[] = []
  for (let h = DAY_FROM / 60; h <= DAY_TO / 60; h += 2) hours.push(h)

  const items = useMemo(() => {
    const map = new Map<string, { top: number; h: number; scene: string; done: boolean }[]>()
    for (const o of occs) {
      if (o.status === 'deferred') continue
      const block = blockMap.get(o.blockId)
      const s = o.startAt ? minutesOf(o.startAt) : onClock(block?.start)
      if (s === null) continue
      const e = o.endAt ? minutesOf(o.endAt) : s + (block?.duration ?? 30)
      const top = Math.max(0, (s - DAY_FROM) * PX)
      const h = Math.max(9, (Math.max(e, s + 15) - Math.max(s, DAY_FROM)) * PX)
      const arr = map.get(o.date) ?? []
      arr.push({ top, h, scene: block?.scene ?? 'rest', done: o.status === 'done' })
      map.set(o.date, arr)
    }
    return map
  }, [occs, blockMap])

  return (
    <Card className="overflow-hidden">
      <div className="flex border-b border-[var(--line-soft)]">
        <div className="w-[30px] shrink-0" />
        {dates.map((d) => {
          const isToday = d === today
          const isOn = d === anchor
          return (
            <button
              key={d}
              onClick={() => onPickDay(d)}
              className="flex flex-1 flex-col items-center py-2"
            >
              <span className="text-[10px] text-[var(--faint)]">{WEEK_CN[isoWeekday(d) - 1]}</span>
              <span
                className={`num mt-0.5 flex h-[20px] w-[20px] items-center justify-center rounded-full text-[12px] ${
                  isToday
                    ? 'bg-[var(--brand)] font-semibold text-white'
                    : isOn
                      ? 'bg-[var(--brand-weak)] font-semibold text-[var(--brand)]'
                      : 'text-neutral-700'
                }`}
              >
                {Number(d.slice(8))}
              </span>
            </button>
          )
        })}
      </div>

      <div className="relative overflow-y-auto" style={{ maxHeight: '58vh' }}>
        <div className="relative flex" style={{ height }}>
          <div className="relative w-[30px] shrink-0">
            {hours.map((h) => (
              <div
                key={h}
                className="num absolute right-1 text-[9px] leading-none text-[var(--faint)]"
                style={{ top: (h * 60 - DAY_FROM) * PX - 4 }}
              >
                {h}:00
              </div>
            ))}
          </div>

          {dates.map((d) => (
            <div
              key={d}
              onClick={() => onPickDay(d)}
              className={`relative flex-1 border-l border-[var(--line-soft)] ${
                d === today ? 'bg-[#fafaff]' : ''
              }`}
            >
              {hours.map((h) => (
                <div
                  key={h}
                  className="absolute inset-x-0 border-t border-dashed border-[var(--line-soft)]"
                  style={{ top: (h * 60 - DAY_FROM) * PX }}
                />
              ))}
              {(items.get(d) ?? []).map((it, i) => (
                <div
                  key={i}
                  className={`absolute inset-x-[1.5px] rounded-[3px] ${
                    it.done ? 'opacity-40' : 'opacity-90'
                  } ${SCENE_BG[it.scene] ?? SCENE_BG.rest}`}
                  style={{ top: it.top, height: it.h }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}

function DayView({
  date,
  occs,
  blockMap,
  onOpenDay,
}: {
  date: string
  occs: Occurrence[]
  blockMap: Map<string, Block>
  onOpenDay: (date: string) => void
}) {
  const list = occs.filter((o) => o.status !== 'deferred')

  return (
    <div className="space-y-3">
      {list.length === 0 ? (
        <Card className="py-12 text-center text-[13px] text-[var(--faint)]">这天没有安排</Card>
      ) : (
        <>
          <DayTimeline occs={list} blocks={blockMap} date={date} onTap={() => onOpenDay(date)} />
          <Card className="divide-y divide-[var(--line-soft)]">
            {list.map((o) => {
              const b = blockMap.get(o.blockId)
              if (!b) return null
              return (
                <button
                  key={o.id}
                  onClick={() => onOpenDay(date)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-[var(--line-soft)]"
                >
                  <span className={`h-8 w-[3px] shrink-0 rounded-full ${SCENE_COLOR[b.scene]}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-neutral-900">{b.title}</span>
                    <span className="num mt-0.5 block text-[11px] text-[var(--muted)]">
                      {o.startAt
                        ? `${new Date(o.startAt).getHours()}:${String(new Date(o.startAt).getMinutes()).padStart(2, '0')}`
                        : `${o.windowFrom ?? ''}–${o.windowTo ?? ''}`}{' '}
                      · {b.duration} 分钟 · {SCENE_LABEL[b.scene] ?? ''}
                    </span>
                  </span>
                  <StatusTag status={o.status} />
                </button>
              )
            })}
          </Card>
        </>
      )}
      <Button variant="primary" className="w-full" onClick={() => onOpenDay(date)}>
        去今日页操作这天
      </Button>
    </div>
  )
}

const SCENE_BG: Record<string, string> = {
  work: 'bg-indigo-400',
  family: 'bg-rose-400',
  self: 'bg-emerald-400',
  rest: 'bg-neutral-300',
}

function onClock(start?: string): number | null {
  if (!start) return null
  const [h, m] = start.split(':').map(Number)
  if (Number.isNaN(h)) return null
  return h * 60 + (m || 0)
}

function StatusTag({ status }: { status: Occurrence['status'] }) {
  const text =
    status === 'done' ? '已完成' : status === 'skipped' ? '已跳过' : status === 'expired' ? '已过期' : '待办'
  const cls =
    status === 'done'
      ? 'bg-[var(--brand-weak)] text-[var(--brand)]'
      : status === 'pending'
        ? 'bg-white text-neutral-500 border border-[var(--line)]'
        : 'bg-neutral-100 text-neutral-500'
  return <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] leading-none ${cls}`}>{text}</span>
}
