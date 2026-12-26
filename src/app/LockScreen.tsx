import { useEffect, useRef, useState } from 'react'
import { getSettings } from '../../db'
import { DEFAULT_PASSCODE, hashPasscode } from '../../lib/passcode'

/** 冷启动时的进入密码页。密码存在本地设置里，默认 788520。 */
export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [stored, setStored] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void (async () => {
      const s = await getSettings()
      setStored(s.passcodeHash || hashPasscode(DEFAULT_PASSCODE))
      inputRef.current?.focus()
    })()
  }, [])

  const submit = () => {
    const expect = stored ?? hashPasscode(DEFAULT_PASSCODE)
    if (hashPasscode(pin) === expect) {
      onUnlock()
      return
    }
    setErr('密码不对')
    setPin('')
    inputRef.current?.focus()
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-8">
      <div className="mb-8 text-center">
        <div className="text-[22px] font-semibold tracking-tight text-neutral-900">日序</div>
        <div className="mt-1 text-[12px] text-[var(--muted)]">输入进入密码</div>
      </div>

      <input
        ref={inputRef}
        value={pin}
        onChange={(e) => {
          setErr('')
          setPin(e.target.value.replace(/\D/g, '').slice(0, 8))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
        }}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        placeholder="••••••"
        className="w-full max-w-[240px] rounded-2xl border border-[var(--line)] bg-white py-3 text-center text-[22px] tracking-[0.5em] outline-none focus:border-[var(--brand)]"
      />

      {err && <div className="mt-3 text-[12px] text-rose-600">{err}</div>}

      <button
        onClick={submit}
        disabled={pin.length === 0}
        className="mt-5 w-full max-w-[240px] rounded-2xl bg-[var(--brand)] py-3 text-[14px] font-medium text-white disabled:opacity-40"
      >
        进入
      </button>

      <div className="mt-6 max-w-[260px] text-center text-[11px] leading-5 text-[var(--faint)]">
        密码在「设置 → 应用密码」里修改。忘了密码只能清除应用数据重来，请记牢。
      </div>
    </div>
  )
}
