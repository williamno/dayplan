import { useEffect, useState } from 'react'
import { TodayPage } from './pages/Today'
import { CalendarPage } from './pages/Calendar'
import { PlanPage } from './pages/Plan'
import { LogPage } from './pages/Log'
import { SettingsPage } from './pages/Settings'
import { Onboarding } from './pages/Onboarding'
import { isNative } from '../features/notify/permission'
import { isCloudConfigured } from '../lib/supabase'
import { CloudGate } from './CloudGate'
import { attachCloudSyncListeners, attachCloudRealtime, refreshFromCloud } from '../lib/cloudSync'

type Tab = 'today' | 'calendar' | 'plan' | 'log' | 'settings'
const ONBOARD_KEY = 'dayplan.onboarded'

function AppContent() {
  const [tab, setTab] = useState<Tab>('today')
  const [jumpDate, setJumpDate] = useState<{ date: string; n: number } | undefined>()
  const [refreshKey, setRefreshKey] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [needOnboard, setNeedOnboard] = useState(
    () => isNative() && localStorage.getItem(ONBOARD_KEY) !== '1',
  )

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

  const tabs: { key: Tab; label: string }[] = [
    { key: 'today', label: '今日' },
    { key: 'calendar', label: '日历' },
    { key: 'plan', label: '计划' },
    { key: 'log', label: '记录' },
    { key: 'settings', label: '设置' },
  ]

  return (
    <div className="flex min-h-full flex-col bg-neutral-100">
      <main className="flex-1 pb-24">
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

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 backdrop-blur">
        <div className="flex">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 py-3 text-[13px] ${
                tab === t.key ? 'font-medium text-indigo-600' : 'text-neutral-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>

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

export function App() {
  return <CloudGate><AppContent /></CloudGate>
}
