import { useEffect, useState } from 'react'
import { db, getActivePlan } from '../../db'
import type { DayLog, Occurrence } from '../../types'
import { addDaysStr, todayStr } from '../../lib/time'
import { downloadText } from '../../lib/download'
import { exportAllData } from '../../features/plan/importer'
import { Button, Card, Empty, Modal } from '../ui'

interface DaySummary {
  date: string
  total: number
  done: number
  skipped: number
  pending: number
  log?: DayLog
}

export function LogPage({ refreshKey }: { refreshKey: number }) {
  const [days, setDays] = useState<DaySummary[]>([])
  const [rate, setRate] = useState(0)
  const [streak, setStreak] = useState(0)
  const [editing, setEditing] = useState<DaySummary | null>(null)
  const [draft, setDraft] = useState<Partial<DayLog>>({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    void (async () => {
      const plan = await getActivePlan()
      const today = todayStr()
      const from = addDaysStr(today, -29)
      const occs: Occurrence[] = plan
        ? await db.occurrences
            .where('date')
            .between(from, today, true, true)
            .and((o) => o.planId === plan.id)
            .toArray()
        : []
      const logs = await db.logs.toArray()
      const logMap = new Map(logs.map((l) => [l.date, l]))
      const byDate = new Map<string, Occurrence[]>()
      for (const o of occs) {
        const list = byDate.get(o.date) ?? []
        list.push(o)
        byDate.set(o.date, list)
      }

      const summaries: DaySummary[] = []
      for (let i = 0; i < 30; i++) {
        const date = addDaysStr(today, -i)
        const list = (byDate.get(date) ?? []).filter((o) => o.status !== 'deferred')
        if (list.length === 0 && !logMap.get(date)) continue
        summaries.push({
          date,
          total: list.length,
          done: list.filter((o) => o.status === 'done').length,
          skipped: list.filter((o) => o.status === 'skipped' || o.status === 'expired').length,
          pending: list.filter((o) => o.status === 'pending').length,
          log: logMap.get(date),
        })
      }

      const totalAll = summaries.reduce((s, d) => s + d.total, 0)
      const doneAll = summaries.reduce((s, d) => s + d.done, 0)
      setRate(totalAll === 0 ? 0 : Math.round((doneAll / totalAll) * 100))

      let s = 0
      for (const d of summaries) {
        if (d.total === 0 || d.done < d.total) break
        s++
      }
      setStreak(s)

      setDays(summaries)
      setLoading(false)
    })()
  }, [refreshKey])

  const openEdit = (day: DaySummary) => {
    setEditing(day)
    setDraft(day.log ?? {})
  }

  const saveEdit = async () => {
    if (!editing) return
    await db.logs.put({
      date: editing.date,
      unfinishedReason: draft.unfinishedReason,
      energy: draft.energy,
      freeNote: draft.freeNote,
      updatedAt: Date.now(),
    })
    setEditing(null)
    const log = await db.logs.get(editing.date)
    setDays((prev) => prev.map((d) => (d.date === editing.date ? { ...d, log } : d)))
  }

  const exportRange = async (days2: number) => {
    const today = todayStr()
    const from = addDaysStr(today, -(days2 - 1))
    const occs = await db.occurrences.where('date').between(from, today, true, true).toArray()
    const logs = await db.logs.where('date').between(from, today, true, true).toArray()
    downloadText(
      `history-${days2}d.json`,
      JSON.stringify({ from, to: today, occurrences: occs, logs }, null, 2),
    )
  }

  return (
    <div className="px-4 pt-4">
      <h1 className="safe-top mb-3 text-[22px] font-semibold">记录</h1>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <Card className="p-3">
          <div className="text-[11px] text-neutral-500">近 30 天完成率</div>
          <div className="mt-1 text-[22px] font-semibold tabular-nums">{rate}%</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-neutral-500">连续全勤</div>
          <div className="mt-1 text-[22px] font-semibold tabular-nums">{streak} 天</div>
        </Card>
      </div>

      <div className="mb-3 flex gap-2">
        <Button onClick={() => void exportRange(7)}>导出近 7 天</Button>
        <Button onClick={() => void exportRange(30)}>导出近 30 天</Button>
        <Button
          onClick={() =>
            void (async () => {
              downloadText(`dayplan-backup-${todayStr()}.json`, await exportAllData())
            })()
          }
        >
          全量备份
        </Button>
      </div>

      {loading && <Empty text="载入中…" />}
      {!loading && days.length === 0 && <Empty text="还没有任何记录" />}

      <div className="space-y-2">
        {days.map((d) => (
          <button key={d.date} className="w-full text-left" onClick={() => openEdit(d)}>
            <Card className="p-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium">{d.date.slice(5)}</span>
                <span className="text-[12px] text-neutral-500">
                  {d.done}/{d.total} 完成
                  {d.skipped > 0 && ` · ${d.skipped} 跳过`}
                </span>
              </div>
              {d.log?.freeNote && (
                <div className="mt-1 line-clamp-2 text-[12px] text-neutral-600">{d.log.freeNote}</div>
              )}
              <div className="mt-1 flex gap-2 text-[11px] text-neutral-400">
                {d.log?.energy ? <span>精力 {d.log.energy}/5</span> : null}
                {d.log?.unfinishedReason ? <span>未完成：{d.log.unfinishedReason}</span> : null}
              </div>
            </Card>
          </button>
        ))}
      </div>

      <Modal open={!!editing} title={editing ? `${editing.date} 复盘` : ''} onClose={() => setEditing(null)}>
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-[12px] text-neutral-500">没完成的原因（可选）</div>
            <input
              className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-[14px]"
              value={draft.unfinishedReason ?? ''}
              onChange={(e) => setDraft({ ...draft, unfinishedReason: e.target.value })}
            />
          </div>
          <div>
            <div className="mb-1 text-[12px] text-neutral-500">精力（可选）</div>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => setDraft({ ...draft, energy: n })}
                  className={`h-9 flex-1 rounded-lg border text-[13px] ${
                    draft.energy === n
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-neutral-200 text-neutral-500'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[12px] text-neutral-500">一句话（可选）</div>
            <textarea
              className="h-20 w-full resize-none rounded-lg border border-neutral-200 px-3 py-2 text-[14px]"
              value={draft.freeNote ?? ''}
              onChange={(e) => setDraft({ ...draft, freeNote: e.target.value })}
            />
          </div>
          <Button variant="primary" className="w-full" onClick={() => void saveEdit()}>
            保存
          </Button>
        </div>
      </Modal>
    </div>
  )
}
