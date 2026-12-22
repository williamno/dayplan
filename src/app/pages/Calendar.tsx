import { useEffect, useMemo, useState } from 'react'
import { db, getActivePlan, getBlocksOfPlan } from '../../db'
import type { Block, Occurrence, PlanMeta } from '../../types'
import { addDaysStr, fmtClock, isoWeekday, todayStr, weekdayLabel } from '../../lib/time'
import { planRange } from '../../features/plan/expand'
import { Button, Card, Modal } from '../ui'

interface DayCell {
  date: string
  total: number
  done: number
  expired: number
  /** 还没有实例（超过展开窗口），只有计划 */
  plannedOnly: boolean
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
  const [month, setMonth] = useState(() => todayStr().slice(0, 7))
  const [occs, setOccs] = useState<Occurrence[]>([])
  const [pick, setPick] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const p = await getActivePlan()
      setPlan(p)
      setBlocks(p ? await getBlocksOfPlan(p.id) : [])
    })()
  }, [refreshKey])

  // 计划还没开始时，直接跳到计划首月，免得打开是一片空白
  useEffect(() => {
    const today = todayStr()
    if (plan && plan.start > today) {
      setMonth(plan.start.slice(0, 7))
    }
  }, [plan])

  const [y, m] = month.split('-').map(Number)
  const daysInMonth = new Date(y, m, 0).getDate()
  const monthFirst = `${month}-01`
  const monthLast = `${month}-${String(daysInMonth).padStart(2, '0')}`

  useEffect(() => {
    void (async () => {
      if (!plan) {
        setOccs([])
        return
      }
      const list = await db.occurrences
        .where('date')
        .between(monthFirst, monthLast, true, true)
        .and((o) => o.planId === plan.id)
        .toArray()
      setOccs(list)
    })()
  }, [plan, monthFirst, monthLast])

  const cells = useMemo(() => {
    const map = new Map<string, DayCell>()
    if (!plan) return map

    const planEnd = addDaysStr(plan.start, plan.days - 1)
    const planned = planRange(blocks, monthFirst, daysInMonth)

    for (const p of planned) {
      if (p.date < plan.start || p.date > planEnd) continue
      const cell = map.get(p.date) ?? { date: p.date, total: 0, done: 0, expired: 0, plannedOnly: true }
      cell.total += 1
      map.set(p.date, cell)
    }

    const seen = new Set<string>()
    for (const o of occs) {
      if (o.status === 'deferred') continue
      const cell =
        map.get(o.date) ?? { date: o.date, total: 0, done: 0, expired: 0, plannedOnly: false }
      if (!seen.has(o.date)) {
        cell.total = 0
        seen.add(o.date)
      }
      cell.plannedOnly = false
      cell.total += 1
      if (o.status === 'done') cell.done += 1
      if (o.status === 'expired') cell.expired += 1
      map.set(o.date, cell)
    }

    return map
  }, [plan, blocks, occs, monthFirst, daysInMonth])

  const monthTotal = Array.from(cells.values()).reduce((s, c) => s + c.total, 0)
  const monthDone = Array.from(cells.values()).reduce((s, c) => s + c.done, 0)

  const shiftMonth = (n: number) => {
    const d = new Date(y, m - 1 + n, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  const leading = isoWeekday(monthFirst) - 1
  const today = todayStr()

  return (
    <div className="px-4 pt-4">
      <header className="safe-top mb-3 flex items-end justify-between">
        <div>
          <div className="text-[22px] font-semibold leading-none">{y} 年 {m} 月</div>
          <div className="mt-1 text-[12px] text-neutral-500">
            {plan ? `${plan.name} · 本月完成 ${monthDone}/${monthTotal}` : '还没有计划'}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-[12px] text-neutral-500"
            onClick={() => shiftMonth(-1)}
          >
            上月
          </button>
          <button
            className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-[12px] text-neutral-500"
            onClick={() => setMonth(today.slice(0, 7))}
          >
            今天
          </button>
          <button
            className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-[12px] text-neutral-500"
            onClick={() => shiftMonth(1)}
          >
            下月
          </button>
        </div>
      </header>

      <Card className="mb-3 p-2">
        <div className="mb-1 grid grid-cols-7">
          {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
            <div key={w} className="py-1 text-center text-[11px] text-neutral-400">
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: leading }, (_, i) => (
            <div key={`pad-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, '0')}`
            const cell = cells.get(date)
            const isToday = date === today
            const total = cell?.total ?? 0
            const done = cell?.done ?? 0
            const allDone = total > 0 && done === total
            const partial = done > 0 && done < total
            const missed = total > 0 && done === 0 && date < today

            const skin = allDone
              ? 'bg-indigo-600 text-white border-indigo-600'
              : partial
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : missed
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : total > 0
                    ? 'bg-white text-neutral-700 border-neutral-200'
                    : 'bg-white text-neutral-300 border-transparent'

            return (
              <button
                key={date}
                onClick={() => setPick(date)}
                className={`flex h-[46px] flex-col items-center justify-center rounded-lg border ${skin} ${
                  isToday ? 'ring-2 ring-indigo-400 ring-offset-1' : ''
                }`}
              >
                <span className="text-[13px] leading-none tabular-nums">{i + 1}</span>
                {total > 0 && (
                  <span className="mt-1 text-[9px] leading-none tabular-nums opacity-70">
                    {done}/{total}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-neutral-400">
        <Legend cls="bg-indigo-600" text="全部完成" />
        <Legend cls="bg-indigo-200" text="部分完成" />
        <Legend cls="bg-amber-300" text="整天没完成" />
        <Legend cls="bg-white border border-neutral-300" text="有安排" />
      </div>

      <Modal
        open={!!pick}
        title={pick ? `${Number(pick.slice(5, 7))} 月 ${Number(pick.slice(8))} 日 周${weekdayLabel(isoWeekday(pick))}` : ''}
        onClose={() => setPick(null)}
      >
        {pick && <DayDetail plan={plan} blocks={blocks} date={pick} onOpenDay={onOpenDay} />}
      </Modal>
    </div>
  )
}

function Legend({ cls, text }: { cls: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`h-2 w-2 rounded-sm ${cls}`} />
      {text}
    </span>
  )
}

function DayDetail({
  plan,
  blocks,
  date,
  onOpenDay,
}: {
  plan?: PlanMeta
  blocks: Block[]
  date: string
  onOpenDay: (date: string) => void
}) {
  const [occs, setOccs] = useState<Occurrence[] | null>(null)

  useEffect(() => {
    void (async () => {
      if (!plan) {
        setOccs([])
        return
      }
      const list = await db.occurrences
        .where('date')
        .equals(date)
        .and((o) => o.planId === plan.id)
        .toArray()
      setOccs(list)
    })()
  }, [plan, date])

  if (!occs) return <div className="py-6 text-center text-[12px] text-neutral-400">载入中…</div>

  const blockMap = new Map(blocks.map((b) => [b.id, b]))
  const rows = occs
    .filter((o) => o.status !== 'deferred')
    .sort((a, b) => timeOf(a).localeCompare(timeOf(b)))

  const plannedOnly =
    rows.length === 0
      ? blocks
          .filter((b) =>
            b.taskType === 'dated' ? b.date === date : (b.weekdays ?? []).includes(isoWeekday(date)),
          )
          .sort((a, b) =>
            (a.start ?? a.window?.from ?? '99:99').localeCompare(b.start ?? b.window?.from ?? '99:99'),
          )
      : []

  const nothing = rows.length === 0 && plannedOnly.length === 0

  return (
    <div className="space-y-2">
      {nothing && <div className="py-6 text-center text-[13px] text-neutral-400">这一天没有安排</div>}

      {rows.map((o) => {
        const b = blockMap.get(o.blockId)
        if (!b) return null
        return (
          <div key={o.id} className="rounded-lg border border-neutral-200 p-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[14px] text-neutral-900">{b.title}</div>
                <div className="mt-0.5 text-[11px] text-neutral-500">{timeOf(o)} · {b.duration} 分钟</div>
              </div>
              <StatusTag status={o.status} />
            </div>
            {b.checklist[0] && (
              <div className="mt-1.5 text-[11px] text-neutral-500">{b.checklist[0]}</div>
            )}
          </div>
        )
      })}

      {plannedOnly.map((b) => (
        <div key={b.pk} className="rounded-lg border border-dashed border-neutral-200 p-2.5">
          <div className="text-[14px] text-neutral-700">{b.title}</div>
          <div className="mt-0.5 text-[11px] text-neutral-400">
            {b.mode === 'fixed' ? `${b.start} 起` : `窗口 ${b.window?.from}–${b.window?.to}`} · {b.duration} 分钟
          </div>
          {b.checklist[0] && <div className="mt-1.5 text-[11px] text-neutral-500">{b.checklist[0]}</div>}
        </div>
      ))}

      <Button
        variant="primary"
        className="w-full"
        onClick={() => {
          onOpenDay(date)
        }}
      >
        在今日页打开这天
      </Button>
    </div>
  )
}

function timeOf(o: Occurrence): string {
  if (o.startAt) {
    return `${fmtClock(new Date(o.startAt).getTime())}–${o.endAt ? fmtClock(new Date(o.endAt).getTime()) : ''}`
  }
  if (o.windowFrom) return `窗口 ${o.windowFrom}–${o.windowTo}`
  return '待安排'
}

function StatusTag({ status }: { status: Occurrence['status'] }) {
  const text =
    status === 'done' ? '已完成' : status === 'skipped' ? '已跳过' : status === 'expired' ? '已过期' : '待办'
  const cls =
    status === 'done'
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
      : status === 'pending'
        ? 'bg-white text-neutral-500 border-neutral-200'
        : 'bg-neutral-100 text-neutral-500 border-neutral-200'
  return <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] ${cls}`}>{text}</span>
}
