import { useEffect, useState } from 'react'
import {
  askNotificationPermission,
  openExactAlarmSettings,
  readPermissions,
  scheduleTestNotification,
  type PermissionReport,
} from '../../features/notify/permission'
import { Button } from '../ui'

/**
 * 首次启动引导。安卓上提醒能不能响，九成取决于这三步。
 * 每一步显示实时状态，并且必须给出「立即验证」的入口。
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [perms, setPerms] = useState<PermissionReport | null>(null)
  const [toast, setToast] = useState('')

  const refresh = async () => setPerms(await readPermissions())

  useEffect(() => {
    void refresh()
  }, [])

  const ok = (v?: string) => v === 'granted'

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white">
      <div className="safe-top flex-1 overflow-y-auto px-5 pt-6">
        <h1 className="text-[24px] font-semibold tracking-tight">让提醒真的响</h1>
        <p className="mt-2 text-[13px] leading-6 text-neutral-500">
          这个 App 的价值全在「到点提醒」。安卓默认会拦掉后台应用，所以这三步必须走完，否则你收不到通知，但界面看起来一切正常。
        </p>

        <div className="mt-6 space-y-3">
          <Step
            index={1}
            title="允许发送通知"
            desc="没有这个权限，所有提醒都是静音的"
            state={ok(perms?.notifications)}
            actionLabel="开启通知"
            onAction={() =>
              void (async () => {
                await askNotificationPermission()
                await refresh()
              })()
            }
          />
          <Step
            index={2}
            title="允许精确闹钟"
            desc="否则系统会把 9:00 的提醒合并到 10:00 才发"
            state={ok(perms?.exactAlarm)}
            actionLabel="去设置"
            onAction={() =>
              void (async () => {
                await openExactAlarmSettings()
                await refresh()
              })()
            }
          />
          <Step
            index={3}
            title="关掉电池优化与自启动限制"
            desc="小米设「无限制」+ 自启动；华为改「手动管理」三项全开；OPPO/vivo 允许后台与自启动"
            state={true}
            actionLabel="我知道了"
            onAction={() => setToast('按上面说明在系统设置里改一次，之后不会再被限制')}
          />
        </div>

        <div className="mt-6 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
          <div className="text-[13px] font-medium text-indigo-900">最后一步：当场验证</div>
          <div className="mt-1 text-[12px] leading-5 text-indigo-700">
            点下面的按钮，把手机锁屏，等 60 秒。响了才说明配置成功。
          </div>
          <Button
            variant="primary"
            className="mt-2 w-full"
            onClick={() =>
              void (async () => {
                await scheduleTestNotification(60)
                setToast('已排一条 60 秒后的提醒，现在锁屏等着')
              })()
            }
          >
            60 秒后提醒我
          </Button>
          {toast && <div className="mt-2 text-[12px] text-indigo-800">{toast}</div>}
        </div>

        <div className="h-8" />
      </div>

      <div className="safe-bottom border-t border-neutral-200 p-4">
        <Button variant="primary" className="w-full" onClick={onDone}>
          进入 App
        </Button>
        <button className="mt-2 w-full py-2 text-[12px] text-neutral-400" onClick={onDone}>
          稍后再说（提醒可能不工作）
        </button>
      </div>
    </div>
  )
}

function Step({
  index,
  title,
  desc,
  state,
  actionLabel,
  onAction,
}: {
  index: number
  title: string
  desc: string
  state: boolean
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="rounded-xl border border-neutral-200 p-3">
      <div className="flex items-start gap-3">
        <div
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] ${
            state ? 'bg-emerald-500 text-white' : 'bg-neutral-200 text-neutral-600'
          }`}
        >
          {state ? '✓' : index}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium text-neutral-900">{title}</div>
          <div className="mt-1 text-[12px] leading-5 text-neutral-500">{desc}</div>
        </div>
      </div>
      <Button className="mt-2 w-full" onClick={onAction}>
        {actionLabel}
      </Button>
    </div>
  )
}
