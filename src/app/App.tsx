import { useEffect, useState } from 'react'
import { TodayPage } from './pages/Today'
import { CalendarPage } from './pages/Calendar'
import { PlanPage } from './pages/Plan'
import { LogPage } from './pages/Log'
import { SettingsPage } from './pages/Settings'
import { Onboarding } from './pages/Onboarding'
import { LockScreen } from './LockScreen'
import { isNative } from '../features/notify/permission'
import { isCloudConfigured } from '../lib/supabase'
import { CloudGate } from './CloudGate'
import { attachCloudSyncListeners, attachCloudRealtime, refreshFromCloud } from '../lib/cloudSync'

type Tab = 'today' | 'calendar' | 'plan' | 'log' | 'settings'
const ONBOARD_KEY = 'dayplan.onboarded'
const UNLOCK_KEY = 'dayplan.unlocked'

function AppContent() {
  const [tab, setTab] = useState<Tab>('today')
  const [jumpDate, setJumpDate] = useState<{ date: string; n: number } | undefined>()
  const [refreshKey, setRefreshKey] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [needOnboard, setNeedOnboard] = useState(
    () => isNative() && localStorage.getItem(ONBOARD_KEY) !== '1',
  )
  // 冷启动要求输密码；同一次会话内切换页面不重复锁
  const [locked, setLocked] = useState(() => sessionStorage.getItem(UNLOCK_KEY) !== '1')

  const bootstrap = async () => {
    const { ensureExpanded, expirePastOccurrences } = await import('../features/plan/expand')
    const { syncNotifications } = await import('../features/notify/scheduler')
    const { getSettings } = await import('../db')
    const { checkPlanSource } = await import('../features/plan/autoUpdate')
    try {
      const settings = await getSettings()
      if (!isCloudConfigured() && settings.planAutoUpdate && settings.planSourceUrl) {
        await checkPlanSource()
      }
      await ensureExpanded()
      await expirePastOccurrences()
      await syncNotifications()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    void bootstrap().then(() => setReady(true))
  }, [])


  useEffect(() => {
    const detachLocal = attachCloudSyncListeners()
    let detachRealtime: () => void = () => {}
    void attachCloudRealtime(() => setRefreshKey((k) => k + 1)).then((detach) => { detachRealtime = detach })
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshFromCloud().then((result) => { if (result.changed) setRefreshKey((k) => k + 1) })
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      detachLocal()
      detachRealtime()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    let handle: { remove: () => void } | undefined
    void (async () => {
      try {
        const mod = await import('@capacitor/app')
        handle = await mod.App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) void bootstrap().then(() => setRefreshKey((k) => k + 1))
        })
      } catch {
        // 网页预览没有原生事件，忽略
      }
    })()
    return () => handle?.remove()
  }, [])

  // 点通知直接落到今日视图，不用自己找
  useEffect(() => {
    let handle: { remove: () => void } | undefined
    void (async () => {
      try {
        const mod = await import('@capacitor/local-notifications')
        handle = await mod.LocalNotifications.addListener('localNotificationActionPerformed', () => {
          setTab('today')
          setRefreshKey((k) => k + 1)
        })
      } catch {
        // 网页端没有该事件
      }
    })()
    return () => handle?.remove()
  }, [])

  const onChanged = () => setRefreshKey((k) => k + 1)

  if (locked) {
    return (
      <LockScreen
        onUnlock={() => {
          sessionStorage.setItem(UNLOCK_KEY, '1')
          setLocked(false)
        }}
      />
    )
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'today', label: '今日' },
    { key: 'calendar', label: '日历' },
    { key: 'plan', label: '计划' },
    { key: 'log', label: '记录' },
    { key: 'settings', label: '设置' },
  ]

  return (
    <div className="min-h-screen bg-[var(--bg)] lg:flex">
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-neutral-200 lg:bg-white">
        <div className="border-b border-neutral-100 px-6 py-6">
          <div className="text-xl font-semibold tracking-tight text-neutral-900">日序 <span className="text-sm font-normal text-neutral-400">DayPlan</span></div>
          <div className="mt-1 text-xs text-neutral-400">个人工作与生活管理</div>
        </div>
        <nav className="space-y-1 p-3">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex w-full items-center rounded-xl px-4 py-3 text-left text-sm transition-colors ${
                tab === t.key ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-neutral-600 hover:bg-neutral-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="mt-auto border-t border-neutral-100 p-4 text-[11px] leading-5 text-neutral-400">
          手机与网页共用同一套计划数据
        </div>
      </aside>

      <div className="min-w-0 flex-1 lg:pl-60">
        <header className="hidden items-center justify-between border-b border-neutral-200 bg-white px-8 py-4 lg:flex">
          <div>
            <div className="text-sm font-medium text-neutral-800">{tabs.find((t) => t.key === tab)?.label}</div>
            <div className="mt-0.5 text-xs text-neutral-400">规划、执行与复盘保持连续</div>
          </div>
          <CloudStatus />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 pb-24 lg:pb-10">
        {!ready ? (
          <div className="flex h-[60vh] items-center justify-center text-[13px] text-neutral-400">
            正在载入计划…
          </div>
        ) : (
          <>
            {tab === 'today' && (
              <TodayPage refreshKey={refreshKey} onChanged={onChanged} jumpDate={jumpDate} />
            )}
            {tab === 'calendar' && (
              <CalendarPage
                refreshKey={refreshKey}
                onOpenDay={(d) => {
                  setJumpDate({ date: d, n: Date.now() })
                  setTab('today')
                }}
              />
            )}
            {tab === 'plan' && <PlanPage refreshKey={refreshKey} onChanged={onChanged} />}
            {tab === 'log' && <LogPage refreshKey={refreshKey} />}
            {tab === 'settings' && <SettingsPage refreshKey={refreshKey} onChanged={onChanged} />}
          </>
        )}
        {error && (
          <div className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] text-red-700">
            启动时出错：{error}
          </div>
        )}
        </main>

        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-white/95 backdrop-blur lg:hidden">
        <div className="flex">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 py-3 text-[12px] ${
                tab === t.key ? 'font-semibold text-[var(--brand)]' : 'text-neutral-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        </nav>
      </div>

      {needOnboard && (
        <Onboarding
          onDone={() => {
            localStorage.setItem(ONBOARD_KEY, '1')
            setNeedOnboard(false)
            // 首次授权通知后立即补排程，不要求用户退出再重新打开 App。
            void bootstrap().then(() => setRefreshKey((k) => k + 1))
          }}
        />
      )}
    </div>
  )
}

function CloudStatus() {
  const [state, setState] = useState<'local' | 'configured' | 'synced' | 'error'>(
    () => isCloudConfigured() ? 'configured' : 'local',
  )
  const [detail, setDetail] = useState('')

  useEffect(() => {
    const success = (event: Event) => {
      const version = (event as CustomEvent<{ version?: number }>).detail?.version
      setState('synced')
      setDetail(version ? `云端版本 v${version}` : '最近同步成功')
    }
    const failure = (event: Event) => {
      const message = (event as CustomEvent<{ message?: string }>).detail?.message
      setState('error')
      setDetail(message || '同步失败，请检查网络')
    }
    window.addEventListener('dayplan:sync-success', success)
    window.addEventListener('dayplan:sync-error', failure)
    return () => {
      window.removeEventListener('dayplan:sync-success', success)
      window.removeEventListener('dayplan:sync-error', failure)
    }
  }, [])

  const label = state === 'local' ? '仅本机保存' : state === 'configured' ? '云同步已配置' : state === 'synced' ? '已同步' : '同步异常'
  const tone = state === 'error' ? 'text-rose-600 bg-rose-50' : state === 'synced' ? 'text-emerald-700 bg-emerald-50' : 'text-neutral-600 bg-neutral-100'
  return (
    <div className={`rounded-full px-3 py-1.5 text-xs ${tone}`} title={detail || label}>
      {label}{detail ? ` · ${detail}` : ''}
    </div>
  )
}

export function App() {
  return <CloudGate><AppContent /></CloudGate>
}
