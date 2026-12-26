import { useEffect, useRef, useState } from 'react'
import { db, getActivePlan, getBlocksMap, getSettings } from '../../db'
import type { Block, DayLog, Occurrence, Settings } from '../../types'
import { addDaysStr, fmtClock, isoWeekday, todayStr, weekdayLabel } from '../../lib/time'
import { pickRecommendation, type Recommendation } from '../../features/schedule/recommend'
import {
  acceptRecommendation,
  completeOccurrence,
  deferToTomorrow,
  markRecommended,
  rescheduleOccurrence,
  restoreToPlan,
  skipOccurrence,
  suppressRecommendation,
  uncompleteOccurrence,
} from '../actions'
import { Button, Card, Empty, Modal, Tag } from '../ui'
import { QuickAdd } from '../components/QuickAdd'
import { InlineAdd } from '../components/InlineAdd'
import { DurationWheel, TimeWheel } from '../components/Wheel'

interface View {
  date: string
  today: Occurrence[]
  around: Occurrence[]
  blocks: Map<string, Block>
  settings: Settings
  rec: Recommendation | null
  log?: DayLog
}

export const SCENE_COLOR: Record<string, string> = {
  work: 'bg-indigo-500',
  family: 'bg-rose-500',
  self: 'bg-emerald-500',
  rest: 'bg-neutral-400',
}

export const SCENE_LABEL: Record<string, string> = {
  work: '工作',
  family: '家庭',
  self: '自我',
  rest: '休息',
}

export function TodayPage({
  refreshKey,
  onChanged,
  jumpDate,
}: {
  refreshKey: number
  onChanged: () => void
  jumpDate?: { date: string; n: number }
}) {
  const [date, setDate] = useState(todayStr())
  const [view, setView] = useState<View | null>(null)
  const [panel, setPanel] = useState<Occurrence | null>(null)
  const [mode, setMode] = useState<'menu' | 'skip' | 'time'>('menu')
  const [timeDraft, setTimeDraft] = useState('')
  const [durationDraft, setDurationDraft] = useState('30')
  const [addOpen, setAddOpen] = useState(false)
  const [note, setNote] = useState('')
  const [recHidden, setRecHidden] = useState(false)
  const [tick, setTick] = useState(0)

  // 从日历点「在今日页打开这天」时跳转
  useEffect(() => {
    if (jumpDate) setDate(jumpDate.date)
  }, [jumpDate])

  // 每分钟重算一次，让空档推荐和「已过期」状态自己跟上时间
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const plan = await getActivePlan()
      const settings = await getSettings()
      const log = await db.logs.get(date)
      if (!plan) {
        if (!cancelled) {
          setView({ date, today: [], around: [], blocks: new Map(), settings, rec: null, log })
          setNote(log?.freeNote ?? '')
        }
        return
      }
      const blocks = await getBlocksMap(plan.id)
      const around = await db.occurrences
        .where('date')
        .anyOf([addDaysStr(date, -1), date])
        .and((o) => o.planId === plan.id)
        .toArray()
      const today = around.filter((o) => o.date === date)
      const rec = pickRecommendation({ now: new Date(), date, occurrences: around, blocks, settings })
      if (!cancelled) {
        setView({ date, today, around, blocks, settings, rec, log })
        setNote(log?.freeNote ?? '')
        setRecHidden(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refreshKey, date, tick])

  if (!view) {
    return <div className="p-6 text-center text-[13px] text-neutral-400">载入中…</div>
  }

  const { today, blocks, rec } = view
  const active = today.filter((o) => o.status !== 'deferred')
  const doneCount = active.filter((o) => o.status === 'done').length
  const pct = active.length === 0 ? 0 : Math.round((doneCount / active.length) * 100)

  const placed = today
    .filter((o) => o.startAt)
    .sort((a, b) => new Date(a.startAt!).getTime() - new Date(b.startAt!).getTime())
  const unplaced = today.filter((o) => !o.startAt && o.status === 'pending')

  const d = new Date(`${date}T00:00:00`)
  const isToday = date === todayStr()

  const refresh = () => {
    onChanged()
  }

  const openPanel = (occ: Occurrence) => {
    setPanel(occ)
    setMode('menu')
    setTimeDraft(occ.startAt ? fmtClock(new Date(occ.startAt).getTime()) : '09:00')
    setDurationDraft(String(blocks.get(occ.blockId)?.duration ?? 30))
  }

  const run = async (fn: () => Promise<void>) => {
    await fn()
    setPanel(null)
    refresh()
  }

  const blockOf = (occ: Occurrence) => blocks.get(occ.blockId)

  const recBlock = rec ? blocks.get(rec.occurrence.blockId) : undefined

  return (
    <div className="px-4 pt-4">
      <header className="safe-top mb-3 flex items-end justify-between">
        <div>
          <div className="text-[26px] font-semibold leading-none tracking-tight">
            {d.getMonth() + 1} 月 {d.getDate()} 日
          </div>
          <div className="mt-1 text-[12px] text-neutral-500">
            {isToday ? '今天' : '非今天'} · 周{weekdayLabel(isoWeekday(date))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-[12px] text-neutral-500"
            onClick={() => setDate(addDaysStr(date, -1))}
          >
            前一天
          </button>
          <button
            className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-[12px] text-neutral-500"
            onClick={() => setDate(isToday ? date : addDaysStr(date, 1))}
            disabled={isToday}
          >
            后一天
          </button>
        </div>
      </header>

      <InlineAdd onAdded={refresh} onJump={setDate} />

      <Card className="mb-3 p-3">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-[13px] text-neutral-500">今日完成</span>
          <span className="text-[13px] font-medium text-neutral-900">
            {doneCount} / {active.length}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
          <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </Card>

      {rec && recBlock && !recHidden && (
        <div className="mb-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
          <div className="text-[12px] text-indigo-700">
            现在有 {Math.floor((rec.slot.to - Date.now()) / 60000)} 分钟空档
          </div>
          <div className="mt-1 text-[15px] font-medium text-indigo-900">
            做「{recBlock.title}」怎么样？
          </div>
          <div className="mt-1 text-[12px] text-indigo-700/80">
            需要 {recBlock.duration} 分钟 · 窗口到 {recBlock.window?.to}
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              variant="primary"
              onClick={() =>
                void run(async () => {
                  await acceptRecommendation(rec.occurrence, recBlock, rec.startAt)
                })
              }
            >
              现在开始
            </Button>
            <Button
              variant="default"
              onClick={() =>
                void run(async () => {
                  await markRecommended(rec.occurrence)
                  setRecHidden(true)
                })
              }
            >
              稍后
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                void run(async () => {
                  await suppressRecommendation(rec.occurrence)
                  setRecHidden(true)
                })
              }
            >
              今天不再推荐
            </Button>
          </div>
        </div>
      )}

      {today.length === 0 && (
        <Empty text={isToday ? '今天还没有安排，去「计划」导入一份吧' : '这天没有安排'} />
      )}

      {placed.length > 0 && (
        <Card className="mb-3 px-2 py-3">
          <DayTimeline occs={placed} blocks={blocks} date={date} onTap={openPanel} />
        </Card>
      )}

      {unplaced.length > 0 && (
        <section className="mt-4">
          <div className="mb-2 px-1 text-[12px] text-neutral-500">待安排（今天之内完成）</div>
          <div className="space-y-2">
            {unplaced.map((occ) => (
              <TaskRow key={occ.id} occ={occ} block={blockOf(occ)} onTap={() => openPanel(occ)} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-4">
        <div className="mb-2 px-1 text-[12px] text-neutral-500">今日一句话</div>
        <Card className="p-3">
          <textarea
            className="h-16 w-full resize-none bg-transparent text-[14px] outline-none placeholder:text-neutral-300"
            placeholder="今天怎么样？一句话就够"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              void (async () => {
                const existing = await db.logs.get(date)
                await db.logs.put({ ...(existing ?? {}), date, freeNote: note, updatedAt: Date.now() })
              })()
            }}
          />
        </Card>
      </section>

      <button
        onClick={() => setAddOpen(true)}
        className="fixed bottom-20 right-4 z-30 flex items-center gap-1 rounded-full bg-indigo-600 px-5 py-3.5 text-[15px] font-medium text-white shadow-lg shadow-indigo-600/30 active:scale-95"
      >
        <span className="text-[17px] leading-none">＋</span>
        记一条
      </button>

      <QuickAdd open={addOpen} onClose={() => setAddOpen(false)} onAdded={refresh} />

      <Modal open={!!panel} title={panel ? blockOf(panel)?.title ?? '任务' : ''} onClose={() => setPanel(null)}>
        {panel && (
          <div className="space-y-3">
            {mode === 'menu' && (
              <>
                <div className="text-[12px] text-neutral-500">
                  {panel.startAt
                    ? `${fmtClock(new Date(panel.startAt).getTime())}–${
                        panel.endAt ? fmtClock(new Date(panel.endAt).getTime()) : ''
                      }`
                    : `窗口 ${blockOf(panel)?.window?.from ?? ''}–${blockOf(panel)?.window?.to ?? ''}`}
                  {' · '}
                  {blockOf(panel)?.duration} 分钟
                  {panel.manualOverride ? ' · 已手动调整' : ''}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="primary"
                    onClick={() => void run(async () => completeOccurrence(panel))}
                  >
                    完成
                  </Button>
                  <Button onClick={() => setMode('skip')}>跳过</Button>
                  <Button onClick={() => setMode('time')}>改时间</Button>
                  <Button onClick={() => void run(async () => deferToTomorrow(panel))}>延至明天</Button>
                  {panel.status === 'done' && (
                    <Button onClick={() => void run(async () => uncompleteOccurrence(panel))}>
                      撤销完成
                    </Button>
                  )}
                  {panel.manualOverride && (
                    <Button
                      onClick={() =>
                        void run(async () => {
                          const b = blockOf(panel)
                          if (b) await restoreToPlan(panel, b)
                        })
                      }
                    >
                      恢复计划值
                    </Button>
                  )}
                </div>
              </>
            )}

            {mode === 'skip' && (
              <div className="space-y-2">
                <div className="text-[12px] text-neutral-500">跳过原因</div>
                {['没时间', '不想做', '计划有变'].map((reason) => (
                  <Button
                    key={reason}
                    className="w-full"
                    onClick={() => void run(async () => skipOccurrence(panel, reason))}
                  >
                    {reason}
                  </Button>
                ))}
                <Button variant="ghost" className="w-full" onClick={() => setMode('menu')}>
                  返回
                </Button>
              </div>
            )}

            {mode === 'time' && (
              <div className="space-y-3">
                <div className="flex gap-1">
                  <div className="flex flex-[2] justify-center">
                    <TimeWheel value={timeDraft} onChange={setTimeDraft} />
                  </div>
                  <div className="flex flex-1 justify-center">
                    <DurationWheel
                      value={Number(durationDraft) || 30}
                      onChange={(v) => setDurationDraft(String(v))}
                    />
                  </div>
                </div>
                <div className="text-[11px] text-neutral-400">上下滑动调整时间，右侧是时长</div>
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() =>
                    void run(async () => {
                      const b = blockOf(panel)
                      if (b) {
                        await rescheduleOccurrence(panel, b, timeDraft, Number(durationDraft) || b.duration)
                      }
                    })
                  }
                >
                  按这个时间和时长重排
                </Button>
                <Button variant="ghost" className="w-full" onClick={() => setMode('menu')}>
                  返回
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}

const PX_PER_MIN = 1.15

export const SCENE_BLOCK: Record<string, string> = {
  work: 'border-indigo-300 bg-indigo-50 text-indigo-900',
  family: 'border-rose-300 bg-rose-50 text-rose-900',
  self: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  rest: 'border-neutral-300 bg-neutral-100 text-neutral-700',
}

/** 某时刻落在当天第几分钟 */
const minOf = (iso?: string): number => {
  if (!iso) return 0
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

/** 一天一条时间轴：块按真实时刻定位，当前时间一条红线，过去的块自动变淡 */
export function DayTimeline({
  occs,
  blocks,
  date,
  onTap,
}: {
  occs: Occurrence[]
  blocks: Map<string, Block>
  date: string
  onTap: (occ: Occurrence) => void
}) {
  const nowRef = useRef<HTMLDivElement>(null)
  const isToday = date === todayStr()
  const nowDate = new Date()
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes()

  const items = occs
    .filter((o) => o.startAt)
    .map((o) => {
      const block = blocks.get(o.blockId)
      const s = minOf(o.startAt)
      const e = o.endAt ? minOf(o.endAt) : s + (block?.duration ?? 30)
      return { occ: o, block, s, e: Math.max(e, s + 15) }
    })
    .sort((a, b) => a.s - b.s)

  if (items.length === 0) return null

  const first = items[0].s
  const last = items[items.length - 1].e
  const startMin = Math.max(0, Math.min(first, isToday ? nowMin : first) - 30)
  const endMin = Math.min(1440, Math.max(last, isToday ? nowMin : last) + 30)

  // 重叠任务并排，最多两列
  const laneEnds: number[] = []
  const laid = items.map((it) => {
    let lane = laneEnds.findIndex((end) => end <= it.s)
    if (lane === -1) {
      laneEnds.push(it.e)
      lane = laneEnds.length - 1
    } else {
      laneEnds[lane] = it.e
    }
    return { ...it, lane }
  })
  const laneCount = Math.min(Math.max(laneEnds.length, 1), 2)

  const hours: number[] = []
  for (let h = Math.ceil(startMin / 60); h * 60 <= endMin; h++) hours.push(h)

  useEffect(() => {
    if (!isToday || !nowRef.current) return
    const top = nowRef.current.getBoundingClientRect().top + window.scrollY - 180
    window.scrollTo({ top: Math.max(0, top) })
    // 只在切到当天时滚一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])

  return (
    <div className="relative" style={{ height: (endMin - startMin) * PX_PER_MIN }}>
      {hours.map((h) => {
        const top = (h * 60 - startMin) * PX_PER_MIN
        return (
          <div key={h}>
            <span
              className="absolute left-0 -translate-y-1/2 text-[10px] tabular-nums text-neutral-400"
              style={{ top }}
            >
              {String(h).padStart(2, '0')}:00
            </span>
            <div className="absolute left-9 right-0 border-t border-neutral-100" style={{ top }} />
          </div>
        )
      })}

      {isToday && nowMin >= startMin && nowMin <= endMin && (
        <div
          ref={nowRef}
          className="absolute left-8 right-0 z-20 flex items-center"
          style={{ top: (nowMin - startMin) * PX_PER_MIN }}
        >
          <span className="-ml-1 h-1.5 w-1.5 rounded-full bg-red-500" />
          <div className="h-px flex-1 bg-red-500" />
          <span className="ml-1 rounded bg-red-500 px-1 text-[9px] leading-3 text-white">
            {fmtClock(nowDate.getTime())}
          </span>
        </div>
      )}

      <div className="absolute bottom-0 left-9 right-0 top-0">
        {laid.map(({ occ, block, s, e, lane }) => {
          if (!block) return null
          const done = occ.status === 'done'
          const past = isToday && e <= nowMin
          const height = Math.max(18, (e - s) * PX_PER_MIN - 2)
          const width = 100 / laneCount
          return (
            <button
              key={occ.id}
              onClick={() => onTap(occ)}
              className={`absolute overflow-hidden rounded-md border px-1.5 py-0.5 text-left leading-tight ${
                SCENE_BLOCK[block.scene] ?? SCENE_BLOCK.self
              } ${done ? 'opacity-45' : past ? 'opacity-70' : ''}`}
              style={{
                top: (s - startMin) * PX_PER_MIN,
                height,
                left: `calc(${lane * width}% + 1px)`,
                width: `calc(${width}% - 3px)`,
              }}
            >
              <div className={`truncate text-[12px] font-medium ${done ? 'line-through' : ''}`}>
                {block.title}
              </div>
              {height > 36 && (
                <div className="truncate text-[10px] opacity-70">
                  {`${fmtClock(new Date(occ.startAt!).getTime())}`}
                  {occ.endAt ? `–${fmtClock(new Date(occ.endAt).getTime())}` : ''} · {block.duration}分
                </div>
              )}
              {height > 56 && block.checklist[0] && (
                <div className="mt-0.5 line-clamp-2 text-[10px] opacity-80">{block.checklist[0]}</div>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TaskRow({
  occ,
  block,
  onTap,
}: {
  occ: Occurrence
  block?: Block
  onTap: () => void
}) {
  if (!block) return null

  const done = occ.status === 'done'
  const skipped = occ.status === 'skipped' || occ.status === 'expired' || occ.status === 'deferred'
  const overdue =
    occ.status === 'pending' && occ.endAt ? new Date(occ.endAt).getTime() < Date.now() : false

  const timeText = occ.startAt
    ? `${fmtClock(new Date(occ.startAt).getTime())}–${occ.endAt ? fmtClock(new Date(occ.endAt).getTime()) : ''}`
    : block.window
      ? `${block.window.from}–${block.window.to}`
      : '待安排'

  return (
    <button
      onClick={onTap}
      className={`flex w-full items-start gap-3 rounded-xl border bg-white p-3 text-left ${
        overdue ? 'border-amber-300' : 'border-neutral-200'
      } ${done || skipped ? 'opacity-55' : ''}`}
    >
      <div className="w-[84px] shrink-0 pt-0.5 text-[11px] tabular-nums leading-4 text-neutral-500">{timeText}</div>
      <div className="min-w-0 flex-1">
        <div className={`text-[15px] ${done ? 'text-neutral-400 line-through' : 'text-neutral-900'}`}>
          {block.title}
        </div>
        {block.checklist[0] && (
          <div className="mt-0.5 truncate text-[12px] text-neutral-500">{block.checklist[0]}</div>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className={`h-1.5 w-1.5 rounded-full ${SCENE_COLOR[block.scene]}`} />
          <span className="text-[11px] text-neutral-500">{SCENE_LABEL[block.scene]}</span>
          {block.protection === 'protected' && <Tag>受保护</Tag>}
          {occ.manualOverride && <Tag>手改</Tag>}
          {occ.parentOccurrenceId && <Tag>延期</Tag>}
          {skipped && <Tag>{occ.skipReason ?? '已跳过'}</Tag>}
        </div>
      </div>
      <div className="pt-0.5 text-[16px] text-neutral-300">{done ? '✓' : '›'}</div>
    </button>
  )
}
