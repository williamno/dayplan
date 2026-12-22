import { useEffect, useRef, useState } from 'react'

const ITEM = 36
const VISIBLE = 5
const PAD = (ITEM * (VISIBLE - 1)) / 2

export interface WheelOption {
  value: string
  label: string
}

/** 上下滑动的滚轮选择器，靠 scroll-snap 定位 */
export function Wheel({
  options,
  value,
  onChange,
}: {
  options: WheelOption[]
  value: string
  onChange: (v: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const suppress = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const idx = Math.max(0, options.findIndex((o) => o.value === value))
  const [active, setActive] = useState(idx)

  useEffect(() => {
    setActive(idx)
  }, [idx])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const target = idx * ITEM
    if (Math.abs(el.scrollTop - target) > 2) {
      suppress.current = true
      el.scrollTop = target
      window.setTimeout(() => {
        suppress.current = false
      }, 80)
    }
  }, [idx])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const handleScroll = () => {
    if (suppress.current) return
    const el = ref.current
    if (!el) return
    // 滑动过程中立刻高亮当前停靠项，等停稳再回调，避免文字发「木」
    const now = Math.max(0, Math.min(options.length - 1, Math.round(el.scrollTop / ITEM)))
    setActive(now)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const cur = ref.current
      if (!cur) return
      const next = Math.max(0, Math.min(options.length - 1, Math.round(cur.scrollTop / ITEM)))
      suppress.current = true
      cur.scrollTo({ top: next * ITEM, behavior: 'smooth' })
      window.setTimeout(() => {
        suppress.current = false
      }, 120)
      const opt = options[next]
      if (opt && opt.value !== value) onChange(opt.value)
    }, 110)
  }

  return (
    <div className="relative flex-1" style={{ height: ITEM * VISIBLE }}>
      {/* 只留两条细线做定位，中间透明，不遮挡数字 */}
      <div
        className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 border-y border-neutral-200"
        style={{ height: ITEM }}
      />
      <div
        ref={ref}
        onScroll={handleScroll}
        className="no-scrollbar h-full snap-y snap-mandatory overflow-y-scroll"
        style={{ paddingTop: PAD, paddingBottom: PAD }}
      >
        {options.map((o, i) => (
          <div
            key={o.value}
            className="flex snap-center items-center justify-center tabular-nums"
            style={{ height: ITEM }}
          >
            <span
              className={`inline-block origin-center text-[15px] transition-all duration-100 ${
                i === active
                  ? 'scale-125 font-semibold text-neutral-900'
                  : 'scale-100 text-neutral-400'
              }`}
            >
              {o.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

const pad = (n: number) => String(n).padStart(2, '0')

export function TimeWheel({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [hRaw, mRaw] = value.split(':')
  const h = pad(Number(hRaw) || 0)
  const m = pad(Number(mRaw) || 0)

  const hours: WheelOption[] = Array.from({ length: 24 }, (_, i) => ({ value: pad(i), label: pad(i) }))
  const minuteSet = new Set<number>(Array.from({ length: 12 }, (_, i) => i * 5))
  minuteSet.add(Number(m))
  const minutes: WheelOption[] = Array.from(minuteSet)
    .sort((a, b) => a - b)
    .map((n) => ({ value: pad(n), label: pad(n) }))

  return (
    <div className="flex items-center gap-1">
      <Wheel options={hours} value={h} onChange={(v) => onChange(`${v}:${m}`)} />
      <span className="text-[18px] text-neutral-300">:</span>
      <Wheel options={minutes} value={m} onChange={(v) => onChange(`${h}:${v}`)} />
    </div>
  )
}

const COMMON_DURATIONS = [5, 10, 15, 20, 25, 30, 45, 60, 75, 90, 120, 150, 180, 240]

export function DurationWheel({
  value,
  onChange,
}: {
  value: number
  onChange: (v: number) => void
}) {
  const set = new Set<number>(COMMON_DURATIONS)
  set.add(value)
  const options: WheelOption[] = Array.from(set)
    .sort((a, b) => a - b)
    .map((n) => ({ value: String(n), label: n >= 60 ? `${n / 60} 小时` : `${n} 分` }))
  return (
    <Wheel
      options={options}
      value={String(value)}
      onChange={(v) => onChange(Number(v))}
    />
  )
}
