import { useEffect, useMemo, useState } from 'react'
import { db, getActivePlan } from '../../db'
import type { Block, PlanMeta } from '../../types'
import { describeParsed, parseQuickAdd, shortDate } from '../../lib/nlp'
import { addDaysStr, todayStr } from '../../lib/time'
import { ensureExpanded, makeOccurrence } from '../../features/plan/expand'
import { syncNotifications } from '../../features/notify/scheduler'
import { DurationWheel, TimeWheel } from './Wheel'
import { Button, Modal } from '../ui'

export function QuickAdd({
  open,
  onClose,
  onAdded,
}: {
  open: boolean
  onClose: () => void
  onAdded: () => void
}) {
  const [text, setText] = useState('')
  const [date, setDate] = useState(todayStr())
  const [start, setStart] = useState('09:00')
  const [duration, setDuration] = useState(30)
  const parsed = useMemo(() => parseQuickAdd(text), [text])

  useEffect(() => {
    setDate(parsed.date)
    setStart(parsed.start)
    setDuration(parsed.duration)
  }, [text])

  useEffect(() => {
    if (!open) setText('')
  }, [open])

  const submit = async () => {
    let plan: PlanMeta | undefined = (await getActivePlan()) as PlanMeta | undefined
    if (!plan) {
      const now = Date.now()
      plan = {
        id: `plan_${now}`,
        name: '我的计划',
        version: 1,
        start: todayStr(),
        days: 90,
        importedAt: now,
        rawJson: '',
        archived: 0,
      }
      await db.plans.put(plan)
    }

    const id = `quick_${Date.now()}`
    const block: Block = {
      pk: `${plan.id}::${id}`,
      planId: plan.id,
      id,
      taskType: 'dated',
      mode: 'fixed',
      title: parsed.title,
      scene: 'self',
      protection: 'normal',
      date,
      start,
      duration,
      timesPerDay: 1,
      priority: 3,
      remind: { before: 5, atStart: true, snooze: 10 },
      checklist: [],
    }
    await db.blocks.put(block)
    // QuickAdd is a real calendar event, not constrained by the imported 90-day plan window.
    const occurrence = makeOccurrence(plan, block, date, 1)
    await db.occurrences.put({ ...occurrence, source: 'manual', manualOverride: true })
    await ensureExpanded()
    await syncNotifications()
    onAdded()
    onClose()
  }

  const dateChips = [
    { label: '今天', value: todayStr() },
    { label: '明天', value: addDaysStr(todayStr(), 1) },
    { label: '后天', value: addDaysStr(todayStr(), 2) },
  ]

  return (
    <Modal open={open} title="记一条" onClose={onClose}>
      <div className="space-y-3">
        <input
          autoFocus
          className="w-full rounded-xl border border-neutral-200 px-3 py-3 text-[15px] outline-none focus:border-indigo-400"
          placeholder="下午3点 和产品对齐需求 30分钟"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit()
          }}
        />

        <div className="rounded-xl bg-neutral-50 px-3 py-2">
          <div className="text-[13px] font-medium text-neutral-800">{parsed.title}</div>
          <div className="mt-0.5 text-[12px] text-indigo-600">
            {date === parsed.date && start === parsed.start && duration === parsed.duration
              ? describeParsed(parsed)
              : `${shortDate(date)} ${start} · ${duration} 分钟`}
          </div>
          {parsed.notes.length > 0 && (
            <div className="mt-1 text-[11px] text-neutral-400">{parsed.notes.join('；')}</div>
          )}
        </div>

        <div className="flex gap-2">
          {dateChips.map((c) => (
            <button
              key={c.value}
              onClick={() => setDate(c.value)}
              className={`flex-1 rounded-lg border py-2 text-[13px] ${
                date === c.value
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-neutral-200 text-neutral-500'
              }`}
            >
              {c.label}
            </button>
          ))}
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-[110px] rounded-lg border border-neutral-200 px-2 text-[12px] text-neutral-500"
          />
        </div>

        <div>
          <div className="mb-1 flex justify-between px-1 text-[11px] text-neutral-400">
            <span>时间</span>
            <span>时长</span>
          </div>
          <div className="flex gap-1">
            <div className="flex flex-[2] justify-center">
              <TimeWheel value={start} onChange={setStart} />
            </div>
            <div className="flex flex-1 justify-center">
              <DurationWheel value={duration} onChange={setDuration} />
            </div>
          </div>
        </div>

        <Button variant="primary" className="w-full py-3 text-[15px]" onClick={() => void submit()}>
          加到{shortDate(date)}
        </Button>
      </div>
    </Modal>
  )
}
