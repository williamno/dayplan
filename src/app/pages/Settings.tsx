import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getSettings, saveSettings } from '../../db'
import type { ProtectedPeriod, Settings } from '../../types'
import {
  askNotificationPermission,
  isNative,
  openExactAlarmSettings,
  readPermissions,
  scheduleTestNotification,
  type PermissionReport,
} from '../../features/notify/permission'
import { syncNotifications } from '../../features/notify/scheduler'
import { exportAllData, importAllData } from '../../features/plan/importer'
import { checkPlanSource } from '../../features/plan/autoUpdate'
import { TimeWheel } from '../components/Wheel'
import { downloadText } from '../../lib/download'
import { DEFAULT_PASSCODE, hashPasscode } from '../../lib/passcode'
import { todayStr } from '../../lib/time'
import { Button, Card, Tag, Modal } from '../ui'

export function SettingsPage({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [perms, setPerms] = useState<PermissionReport | null>(null)
  const [sourceDraft, setSourceDraft] = useState('')
  const [checking, setChecking] = useState(false)
  const [toast, setToast] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    const s = await getSettings()
    setSettings(s)
    setSourceDraft(s.planSourceUrl)
    setPerms(await readPermissions())
  }

  useEffect(() => {
    void load()
  }, [refreshKey])

  const patch = async (p: Partial<Settings>) => {
    const next = { ...(settings as Settings), ...p }
    setSettings(next)
    await saveSettings(p)
  }

  const setPeriods = async (key: 'protection' | 'meals', list: ProtectedPeriod[]) => {
    await patch({ [key]: list } as Partial<Settings>)
  }

  if (!settings) return <div className="p-6 text-center text-[13px] text-neutral-400">载入中…</div>

  const paused = settings.recommendationPausedUntil > Date.now()

  return (
    <div className="px-4 pt-4">
      <h1 className="safe-top mb-3 text-[22px] font-semibold">设置</h1>

      <Section title="时间窗口">
        <Row label="一天从几点开始算">
          <TimeInput value={settings.workFrom} onChange={(v) => void patch({ workFrom: v })} />
        </Row>
        <Row label="到几点结束">
          <TimeInput value={settings.workTo} onChange={(v) => void patch({ workTo: v })} />
        </Row>
        <Row label="任务间缓冲（分钟）">
          <NumberInput
            value={settings.bufferMinutes}
            onChange={(v) => void patch({ bufferMinutes: v })}
          />
        </Row>
      </Section>

      <Section title="免打扰">
        <Row label="从">
          <TimeInput value={settings.quietFrom} onChange={(v) => void patch({ quietFrom: v })} />
        </Row>
        <Row label="到">
          <TimeInput value={settings.quietTo} onChange={(v) => void patch({ quietTo: v })} />
        </Row>
        <Row label="弹性任务窗口结束前提醒">
          <button
            onClick={() => void patch({ remindBeforeWindowEnd: !settings.remindBeforeWindowEnd })}
            className={`rounded-md border px-2 py-1 text-[12px] ${
              settings.remindBeforeWindowEnd
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                : 'border-neutral-200 text-neutral-500'
            }`}
          >
            {settings.remindBeforeWindowEnd ? '已开启' : '已关闭'}
          </button>
        </Row>
      </Section>

      <Section title="保护时段（不被推荐占用）">
        {settings.protection.map((p, i) => (
          <div key={`p-${i}`} className="flex items-center gap-2 py-1.5">
            <input
              className="w-16 rounded-md border border-neutral-200 px-2 py-1 text-[12px]"
              value={p.label}
              onChange={(e) => {
                const list = [...settings.protection]
                list[i] = { ...p, label: e.target.value }
                void setPeriods('protection', list)
              }}
            />
            <TimeInput
              value={p.from}
              onChange={(v) => {
                const list = [...settings.protection]
                list[i] = { ...p, from: v }
                void setPeriods('protection', list)
              }}
            />
            <span className="text-neutral-300">–</span>
            <TimeInput
              value={p.to}
              onChange={(v) => {
                const list = [...settings.protection]
                list[i] = { ...p, to: v }
                void setPeriods('protection', list)
              }}
            />
            <button
              className="ml-auto text-[11px] text-neutral-400"
              onClick={() => void setPeriods('protection', settings.protection.filter((_, k) => k !== i))}
            >
              删除
            </button>
          </div>
        ))}
        <Button
          className="mt-1"
          onClick={() =>
            void setPeriods('protection', [...settings.protection, { label: '新时段', from: '21:00', to: '22:00' }])
          }
        >
          + 添加保护时段
        </Button>
      </Section>

      <Section title="用餐时段（同样不参与空档）">
        {settings.meals.map((p, i) => (
          <div key={`m-${i}`} className="flex items-center gap-2 py-1.5">
            <input
              className="w-16 rounded-md border border-neutral-200 px-2 py-1 text-[12px]"
              value={p.label}
              onChange={(e) => {
                const list = [...settings.meals]
                list[i] = { ...p, label: e.target.value }
                void setPeriods('meals', list)
              }}
            />
            <TimeInput
              value={p.from}
              onChange={(v) => {
                const list = [...settings.meals]
                list[i] = { ...p, from: v }
                void setPeriods('meals', list)
              }}
            />
            <span className="text-neutral-300">–</span>
            <TimeInput
              value={p.to}
              onChange={(v) => {
                const list = [...settings.meals]
                list[i] = { ...p, to: v }
                void setPeriods('meals', list)
              }}
            />
          </div>
        ))}
      </Section>

      <Section title="空档推荐">
        <Row label="当前状态">
          <Tag tone={paused ? 'neutral' : 'brand'}>{paused ? '已暂停' : '开启中'}</Tag>
        </Row>
        <div className="mt-2 flex gap-2">
          <Button
            onClick={() =>
              void patch({ recommendationPausedUntil: Date.now() + 60 * 60000 })
            }
          >
            暂停 1 小时
          </Button>
          <Button onClick={() => void patch({ recommendationPausedUntil: 0 })}>恢复</Button>
        </div>
      </Section>

      <Section title="提醒权限">
        {!isNative() && (
          <div className="mb-2 rounded-lg bg-amber-50 p-2 text-[12px] text-amber-700">
            当前是网页预览，提醒只在打包成 APK 后生效。
          </div>
        )}
        <Row label="通知权限">
          <Status ok={perms?.notifications === 'granted'} text={statusText(perms?.notifications)} />
        </Row>
        <Row label="精确闹钟">
          <Status ok={perms?.exactAlarm === 'granted'} text={statusText(perms?.exactAlarm)} />
        </Row>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            variant="primary"
            onClick={() =>
              void (async () => {
                await askNotificationPermission()
                await syncNotifications()
                await load()
              })()
            }
          >
            申请通知权限
          </Button>
          <Button
            onClick={() =>
              void (async () => {
                await openExactAlarmSettings()
                await syncNotifications()
                await load()
              })()
            }
          >
            打开精确闹钟设置
          </Button>
          <Button
            onClick={() =>
              void (async () => {
                await scheduleTestNotification(60)
                setToast('已排一条 60 秒后的测试提醒，锁屏等它响')
              })()
            }
          >
            测试提醒
          </Button>
        </div>
        <div className="mt-2 text-[11px] leading-5 text-neutral-400">
          小米/红米：省电策略设为「无限制」并开启自启动；华为/荣耀：应用启动管理改「手动管理」三项全开；OPPO/vivo：允许后台运行并允许自启动。
        </div>
        {toast && <div className="mt-2 text-[12px] text-indigo-600">{toast}</div>}
      </Section>

      <Section title="自动更新计划">
        <div className="mb-2 text-[11px] text-neutral-400">
          填 GitHub raw 或 Gist 的 JSON 链接，远端 version 变大时会自动合并，不会覆盖你的打卡记录。
        </div>
        <input
          className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-[12px]"
          placeholder="http://110.42.136.151:8081/plan.json"
          value={sourceDraft}
          onChange={(e) => setSourceDraft(e.target.value)}
          onBlur={() => void patch({ planSourceUrl: sourceDraft.trim() })}
        />
        <Row label="启动时自动检查">
          <button
            onClick={() => void patch({ planAutoUpdate: !settings.planAutoUpdate })}
            className={`rounded-md border px-2 py-1 text-[12px] ${
              settings.planAutoUpdate
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                : 'border-neutral-200 text-neutral-500'
            }`}
          >
            {settings.planAutoUpdate ? '已开启' : '已关闭'}
          </button>
        </Row>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            disabled={checking}
            onClick={() =>
              void (async () => {
                setChecking(true)
                const res = await checkPlanSource()
                setToast(res.message)
                setChecking(false)
                await load()
                onChanged()
              })()
            }
          >
            {checking ? '检查中…' : '立即检查'}
          </Button>
          {settings.lastPlanMessage && (
            <span className="text-[12px] text-neutral-500">{settings.lastPlanMessage}</span>
          )}
        </div>
      </Section>

      <Section title="数据">
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() =>
              void (async () => {
                downloadText(`dayplan-backup-${todayStr()}.json`, await exportAllData())
              })()
            }
          >
            导出全量备份
          </Button>
          <Button onClick={() => fileRef.current?.click()}>从备份恢复</Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) =>
              void (async () => {
                const file = e.target.files?.[0]
                if (!file) return
                await importAllData(await file.text())
                setToast('恢复完成')
                await load()
                onChanged()
              })()
            }
          />
        </div>
        <div className="mt-2 text-[11px] leading-5 text-neutral-400">
          数据只存在这台手机上。网页存储可能被系统清理，建议每周导出一次备份到网盘。
        </div>
      </Section>

      <Section title="应用密码">
        <PasscodeEditor
          onSave={async (hash) => {
            await patch({ passcodeHash: hash })
          }}
          onToast={setToast}
        />
        <div className="mt-2 text-[11px] leading-5 text-neutral-400">
          每次重新打开 App / 刷新网页都要输入。忘了密码只能清除应用数据，请记牢。
        </div>
      </Section>

      <div className="pb-6 pt-2 text-center text-[11px] text-neutral-400">日序 v0.1.0</div>
    </div>
  )
}

function PasscodeEditor({
  onSave,
  onToast,
}: {
  onSave: (hash: string) => void | Promise<void>
  onToast: (msg: string) => void
}) {
  const [oldPin, setOldPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [msg, setMsg] = useState('')

  const save = async () => {
    const s = await getSettings()
    const expect = s.passcodeHash || hashPasscode(DEFAULT_PASSCODE)
    if (hashPasscode(oldPin) !== expect) {
      setMsg('当前密码不对')
      return
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      setMsg('新密码要 4–8 位数字')
      return
    }
    await onSave(hashPasscode(newPin))
    setOldPin('')
    setNewPin('')
    setMsg('已更新')
    onToast('进入密码已更新')
  }

  return (
    <div>
      <Row label="当前密码">
        <input
          value={oldPin}
          onChange={(e) => {
            setMsg('')
            setOldPin(e.target.value.replace(/\D/g, '').slice(0, 8))
          }}
          type="password"
          inputMode="numeric"
          placeholder="默认 788520"
          className="w-28 rounded-lg border border-neutral-200 px-2 py-1 text-right text-[13px] outline-none focus:border-indigo-400"
        />
      </Row>
      <Row label="新密码">
        <input
          value={newPin}
          onChange={(e) => {
            setMsg('')
            setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))
          }}
          type="password"
          inputMode="numeric"
          placeholder="4–8 位数字"
          className="w-28 rounded-lg border border-neutral-200 px-2 py-1 text-right text-[13px] outline-none focus:border-indigo-400"
        />
      </Row>
      <div className="mt-2 flex items-center justify-between">
        <span className={`text-[11px] ${msg === '已更新' ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</span>
        <Button variant="primary" onClick={() => void save()}>
          保存密码
        </Button>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <div className="mb-2 px-1 text-[12px] text-neutral-500">{title}</div>
      <Card className="p-3">{children}</Card>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-[13px] text-neutral-700">{label}</span>
      {children}
    </div>
  )
}

function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  return (
    <>
      <button
        onClick={() => {
          setDraft(value)
          setOpen(true)
        }}
        className="rounded-md border border-neutral-200 px-2.5 py-1 text-[13px] tabular-nums text-neutral-700"
      >
        {value}
      </button>
      <Modal open={open} title="选择时间" onClose={() => setOpen(false)}>
        <div className="flex justify-center">
          <div className="w-44">
            <TimeWheel value={draft} onChange={setDraft} />
          </div>
        </div>
        <Button
          variant="primary"
          className="mt-4 w-full py-3"
          onClick={() => {
            onChange(draft)
            setOpen(false)
          }}
        >
          确定
        </Button>
      </Modal>
    </>
  )
}

function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <input
      type="number"
      value={value}
      min={0}
      max={30}
      onChange={(e) => onChange(Math.max(0, Math.min(30, Number(e.target.value) || 0)))}
      className="w-16 rounded-md border border-neutral-200 px-2 py-1 text-[13px] tabular-nums"
    />
  )
}

function Status({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span className={`text-[12px] ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>{text}</span>
  )
}

function statusText(v?: string): string {
  if (v === 'granted') return '已开启'
  if (v === 'denied') return '已拒绝'
  if (v === 'unsupported') return '不支持'
  return '未开启'
}
