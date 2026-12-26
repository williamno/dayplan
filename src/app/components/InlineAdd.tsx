import { useMemo, useRef, useState } from 'react'
import { describeParsed, parseQuickAdd } from '../../lib/nlp'
import { todayStr } from '../../lib/time'
import { createManualOccurrence } from '../../features/plan/quickCreate'

/**
 * 今日页顶部的常驻输入框：写一句话就建日程，边说边解析。
 * 输入为空时保持一行高度，不占地方；一有内容就展开预览，回车即加。
 */
export function InlineAdd({
  onAdded,
  onJump,
}: {
  onAdded: () => void
  onJump?: (date: string) => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseQuickAdd(text), [text])
  const ready = text.trim().length > 0

  const submit = async () => {
    if (!ready || busy) return
    setBusy(true)
    try {
      await createManualOccurrence({
        title: parsed.title,
        date: parsed.date,
        start: parsed.start,
        duration: parsed.duration,
      })
      const label = `${parsed.date === todayStr() ? '今天' : parsed.date.slice(5)} ${parsed.start}`
      setFlash(`已加到 ${label}`)
      setText('')
      if (parsed.date !== todayStr()) onJump?.(parsed.date)
      onAdded()
      window.setTimeout(() => setFlash(''), 2400)
      inputRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-3">
      <div className="rounded-xl border border-neutral-200 bg-white px-3 py-2 focus-within:border-indigo-400">
        <div className="flex items-center gap-2">
          <span className="text-[16px] leading-none text-neutral-300">＋</span>
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
            }}
            placeholder="说一句：下午3点和张总看展厅 1小时"
            className="flex-1 bg-transparent py-1.5 text-[15px] outline-none placeholder:text-neutral-400"
            enterKeyHint="done"
          />
          {ready && (
            <button
              onClick={() => void submit()}
              disabled={busy}
              className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-50"
            >
              添加
            </button>
          )}
        </div>

        {ready && (
          <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-neutral-100 pt-1.5 pl-6">
            <div className="min-w-0">
              <span className="text-[13px] font-medium text-neutral-800">{parsed.title}</span>
              <span className="ml-2 text-[12px] text-indigo-600">{describeParsed(parsed)}</span>
            </div>
            {parsed.notes.length > 0 && (
              <span className="shrink-0 text-[11px] text-neutral-400">{parsed.notes[0]}</span>
            )}
          </div>
        )}
      </div>
      {flash && <div className="mt-1 pl-1 text-[11px] text-emerald-600">{flash}</div>}
    </div>
  )
}
