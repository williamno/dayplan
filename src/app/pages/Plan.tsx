import { useEffect, useRef, useState } from 'react'
import { db, getActivePlan, getBlocksOfPlan } from '../../db'
import type { Block, PlanMeta } from '../../types'
import { addDaysStr, isoWeekday, todayStr, weekdayLabel } from '../../lib/time'
import {
  commitImport,
  exportCurrentPlan,
  previewImport,
  type ImportMode,
  type ImportPreview,
} from '../../features/plan/importer'
import { downloadText } from '../../lib/download'
import { Button, Card, Empty, Modal, Tag } from '../ui'
import { QuickAdd } from '../components/QuickAdd'

export function PlanPage({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [plan, setPlan] = useState<PlanMeta | undefined>()
  const [blocks, setBlocks] = useState<Block[]>([])
  const [text, setText] = useState('')
  const [mode, setMode] = useState<ImportMode>('merge')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    const p = await getActivePlan()
    setPlan(p)
    setBlocks(p ? await getBlocksOfPlan(p.id) : [])
  }

  useEffect(() => {
    void load()
  }, [refreshKey])

  const doPreview = async () => {
    if (!text.trim()) {
      setMessage('先把 JSON 粘进来')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const result = await previewImport(text, mode)
      setPreview(result)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const doCommit = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const res = await commitImport(preview)
      setPreview(null)
      setText('')
      setMessage(`导入完成，新增 ${res.expanded} 条日程`)
      await load()
      onChanged()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setText(await file.text())
  }

  const monday = addDaysStr(todayStr(), -(isoWeekday(todayStr()) - 1))
  const week = Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i))

  const itemsOf = (date: string) =>
    blocks
      .filter((b) =>
        b.taskType === 'dated' ? b.date === date : (b.weekdays ?? []).includes(isoWeekday(date)),
      )
      .sort((a, b) => (a.start ?? a.window?.from ?? '99:99').localeCompare(b.start ?? b.window?.from ?? '99:99'))

  const removeBlock = async (block: Block) => {
    await db.blocks.delete(block.pk)
    const stale = await db.occurrences
      .where('date')
      .aboveOrEqual(todayStr())
      .filter((o) => o.blockId === block.id && o.status === 'pending')
      .toArray()
    await db.occurrences.bulkDelete(stale.map((o) => o.id))
    await load()
    onChanged()
  }

  return (
    <div className="px-4 pt-4">
      <h1 className="safe-top mb-3 text-[22px] font-semibold">计划</h1>

      {plan ? (
        <Card className="mb-3 p-3">
          <div className="flex items-center justify-between">
            <div className="text-[15px] font-medium">{plan.name}</div>
            <Tag tone="brand">v{plan.version}</Tag>
          </div>
          <div className="mt-1 text-[12px] text-neutral-500">
            {plan.start} 起 · {plan.days} 天 · {blocks.length} 个任务模板
          </div>
        </Card>
      ) : (
        <Card className="mb-3 p-3 text-[13px] text-neutral-500">还没有计划，先导入一份 JSON</Card>
      )}

      <section className="mb-4">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[12px] text-neutral-500">本周</span>
          <button className="text-[12px] text-indigo-600" onClick={() => setAddOpen(true)}>
            + 记一条
          </button>
        </div>
        <Card className="divide-y divide-neutral-100">
          {week.map((date) => {
            const items = itemsOf(date)
            const isToday = date === todayStr()
            return (
              <div key={date} className="flex gap-3 p-3">
                <div className="w-12 shrink-0">
                  <div className={`text-[12px] ${isToday ? 'font-medium text-indigo-600' : 'text-neutral-500'}`}>
                    周{weekdayLabel(isoWeekday(date))}
                  </div>
                  <div className="text-[11px] text-neutral-400">{date.slice(5)}</div>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  {items.length === 0 && <div className="text-[12px] text-neutral-300">—</div>}
                  {items.map((b) => (
                    <div key={b.pk} className="flex items-baseline gap-2">
                      <span className="w-10 shrink-0 text-[11px] tabular-nums text-neutral-400">
                        {b.start ?? b.window?.from ?? ''}
                      </span>
                      <span className="truncate text-[13px] text-neutral-800">{b.title}</span>
                      <span className="shrink-0 text-[11px] text-neutral-400">
                        {b.mode === 'flexible' ? '弹性' : `${b.duration}m`}
                      </span>
                      {b.protection === 'protected' && <span className="text-[11px] text-rose-500">锁</span>}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </Card>
      </section>

      {blocks.length > 0 && (
        <section className="mb-4">
          <div className="mb-2 px-1 text-[12px] text-neutral-500">任务模板（删除会清掉未来的未完成日程）</div>
          <Card className="divide-y divide-neutral-100">
            {blocks.map((b) => (
              <div key={b.pk} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] text-neutral-800">{b.title}</div>
                  <div className="mt-0.5 text-[11px] text-neutral-400">
                    {b.taskType === 'dated'
                      ? b.date
                      : `周${(b.weekdays ?? []).map((w) => weekdayLabel(w)).join('、')}`}
                    {' · '}
                    {b.mode === 'fixed'
                      ? `${b.start} 起 ${b.duration} 分钟`
                      : `窗口 ${b.window?.from}–${b.window?.to}，${b.duration} 分钟`}
                  </div>
                </div>
                <button
                  className="shrink-0 rounded-md border border-neutral-200 px-2 py-1 text-[11px] text-neutral-500"
                  onClick={() => void removeBlock(b)}
                >
                  删除
                </button>
              </div>
            ))}
          </Card>
        </section>
      )}

      <section>
        <div className="mb-2 px-1 text-[12px] text-neutral-500">导入计划</div>
        <Card className="p-3">
          <div className="mb-2 flex gap-2">
            {(
              [
                { key: 'merge', label: '合并' },
                { key: 'new', label: '新建' },
                { key: 'replaceDay', label: '替换某天' },
              ] as { key: ImportMode; label: string }[]
            ).map((m) => (
              <button
                key={m.key}
                onClick={() => setMode(m.key)}
                className={`rounded-lg border px-2.5 py-1.5 text-[12px] ${
                  mode === m.key
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-neutral-200 text-neutral-500'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <textarea
            className="h-28 w-full resize-none rounded-lg border border-neutral-200 p-2 text-[12px] leading-5 outline-none"
            placeholder='把 AI 生成的 JSON 粘到这里，或下面选文件'
            value={text}
            onChange={(e) => setText(e.target.value)}
          />

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button onClick={doPreview} variant="primary" disabled={busy}>
              预览变更
            </Button>
            <Button onClick={() => fileRef.current?.click()}>选择 JSON 文件</Button>
            <Button
              onClick={() =>
                void (async () => {
                  const res = await fetch('sample-plan.json')
                  if (res.ok) setText(await res.text())
                })()
              }
            >
              载入内置计划
            </Button>
            <Button
              onClick={() =>
                void (async () => {
                  const json = await exportCurrentPlan()
                  if (!json) return setMessage('还没有可导出的计划')
                  downloadText(`plan-v${plan?.version ?? 1}.json`, json)
                })()
              }
            >
              导出计划
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json,text/plain"
              className="hidden"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </div>

          {message && <div className="mt-2 text-[12px] text-neutral-600">{message}</div>}
        </Card>
      </section>

      {blocks.length === 0 && plan && <Empty text="计划里还没有任务模板" />}

      <Modal open={!!preview} title="导入预览" onClose={() => setPreview(null)}>
        {preview && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-[13px]">
              <Row label="新增模板" value={preview.addedIds.length} />
              <Row label="更新模板" value={preview.updatedIds.length} />
              <Row label="保留旧模板" value={preview.keptIds.length} />
              <Row label="将重建日程" value={preview.affectedOccurrences} />
            </div>

            {preview.issues.length > 0 && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-neutral-50 p-2">
                {preview.issues.map((issue, i) => (
                  <div
                    key={i}
                    className={`text-[12px] ${
                      issue.level === 'error'
                        ? 'text-red-600'
                        : issue.level === 'conflict'
                          ? 'text-amber-600'
                          : 'text-neutral-600'
                    }`}
                  >
                    {issue.level === 'error' ? '错误' : issue.level === 'conflict' ? '冲突' : '提示'}：
                    {issue.message}
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="primary" onClick={doCommit} disabled={preview.blocked || busy}>
                {preview.blocked ? '有错误，不能导入' : '确认导入'}
              </Button>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                取消
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <QuickAdd
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          void load()
          onChanged()
        }}
      />
    </div>
  )
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2">
      <span className="text-neutral-500">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  )
}
