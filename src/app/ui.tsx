import type { ReactNode } from 'react'

export function Button({
  children,
  onClick,
  variant = 'default',
  disabled,
  className = '',
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'default' | 'primary' | 'ghost' | 'danger'
  disabled?: boolean
  className?: string
}) {
  const base =
    'inline-flex items-center justify-center rounded-lg px-3 py-2 text-[13px] leading-none transition active:scale-[0.98] disabled:opacity-40'
  const styles = {
    default: 'bg-white text-neutral-800 border border-neutral-200',
    primary: 'bg-indigo-600 text-white',
    ghost: 'bg-transparent text-neutral-500',
    danger: 'bg-white text-red-600 border border-red-200',
  }
  return (
    <button className={`${base} ${styles[variant]} ${className}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-neutral-200 bg-white ${className}`}>{children}</div>
  )
}

export function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean
  title: string
  children: ReactNode
  onClose: () => void
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/30" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[16px] font-medium text-neutral-900">{title}</h3>
          <button className="px-2 text-neutral-400" onClick={onClose}>
            关闭
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return <div className="py-10 text-center text-[13px] text-neutral-400">{text}</div>
}

export function Tag({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'brand' }) {
  const cls =
    tone === 'brand'
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
      : 'bg-neutral-100 text-neutral-600 border-neutral-200'
  return (
    <span className={`rounded-md border px-1.5 py-0.5 text-[11px] leading-none ${cls}`}>{children}</span>
  )
}
