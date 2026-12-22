import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getSupabase, isCloudConfigured } from '../lib/supabase'
import {
  chooseCloudAsSource,
  chooseLocalAsSource,
  initializeCloudSync,
  getCloudSnapshot,
  type BootstrapResult,
  type CloudRow,
} from '../lib/cloudSync'

type Props = { children: ReactNode }

export function CloudGate({ children }: Props) {
  const [session, setSession] = useState<Session | null>(null)
  const [checking, setChecking] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [choice, setChoice] = useState<Extract<BootstrapResult, { status: 'choose-source' }> | null>(null)
  const [ready, setReady] = useState(false)
  const [liveConflict, setLiveConflict] = useState<CloudRow | null>(null)

  useEffect(() => {
    const supabase = getSupabase()
    if (!supabase) { setChecking(false); setReady(true); return }
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) setMessage(error.message)
      setSession(data.session)
      setChecking(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setReady(false)
      setChoice(null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session || !isCloudConfigured()) return
    let active = true
    setBusy(true)
    void initializeCloudSync().then((result) => {
      if (!active) return
      if (result.status === 'choose-source') setChoice(result)
      else setReady(true)
    }).catch((error) => {
      if (active) setMessage(error instanceof Error ? error.message : String(error))
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [session])


  useEffect(() => {
    if (!session || !ready) return
    const onConflict = () => {
      void getCloudSnapshot().then((row) => { if (row) setLiveConflict(row) })
    }
    window.addEventListener('dayplan:sync-conflict', onConflict)
    return () => window.removeEventListener('dayplan:sync-conflict', onConflict)
  }, [session, ready])

  const signIn = async (event: FormEvent) => {
    event.preventDefault()
    const supabase = getSupabase()
    if (!supabase) return
    setBusy(true)
    setMessage('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setMessage(error.message)
    setBusy(false)
  }

  if (!isCloudConfigured()) return <>{children}</>
  if (checking || busy) return <Screen title="正在连接日序云端" detail="正在安全验证账号并检查数据同步…" />
  if (!session) {
    return (
      <div className="min-h-screen bg-neutral-100 px-5 py-12">
        <div className="mx-auto max-w-sm rounded-2xl bg-white p-6 shadow-sm">
          <div className="mb-2 text-2xl font-semibold text-neutral-900">日序 DayPlan</div>
          <p className="mb-6 text-sm text-neutral-500">登录个人账号，在手机和网页之间同步计划。</p>
          <form onSubmit={(e) => void signIn(e)} className="space-y-3">
            <label className="block text-xs text-neutral-600">邮箱
              <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-200 px-3 py-3 text-sm" placeholder="你的登录邮箱" />
            </label>
            <label className="block text-xs text-neutral-600">密码
              <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-200 px-3 py-3 text-sm" placeholder="登录密码" />
            </label>
            <button disabled={busy} className="w-full rounded-lg bg-indigo-600 py-3 text-sm font-medium text-white disabled:opacity-50">{busy ? '登录中…' : '登录'}</button>
          </form>
          {message && <p className="mt-3 text-xs text-red-600">{message}</p>}
          <p className="mt-5 text-[11px] leading-5 text-neutral-400">此应用仅限预先创建的个人账号使用，不开放公开注册。</p>
        </div>
      </div>
    )
  }

  if (choice) {
    return (
      <div className="min-h-screen bg-neutral-100 px-5 py-12">
        <div className="mx-auto max-w-md rounded-2xl bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold">选择首次同步来源</h1>
          <p className="mt-2 text-sm leading-6 text-neutral-600">检测到这台设备和云端都有计划数据。为防止覆盖，请选择保留哪一份作为初始版本。</p>
          <div className="mt-4 rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">
            <p>本机：{choice.localHasData ? '检测到已有计划' : '暂无计划'}</p>
            <p className="mt-1">云端：{choice.cloudHasData ? '检测到已有云端计划' : '暂无云端计划'}</p>
            <p className="mt-1">云端版本：{choice.version}</p>
          </div>
          <button className="mt-4 w-full rounded-lg bg-indigo-600 py-3 text-sm font-medium text-white" onClick={() => void (async () => {
            setBusy(true); setMessage('')
            try { await chooseCloudAsSource(choice.remote!); setChoice(null); setReady(true) }
            catch (e) { setMessage(e instanceof Error ? e.message : String(e)) }
            finally { setBusy(false) }
          })()}>使用云端数据覆盖本机</button>
          <button className="mt-2 w-full rounded-lg border border-neutral-200 py-3 text-sm font-medium text-neutral-700" onClick={() => void (async () => {
            setBusy(true); setMessage('')
            try { await chooseLocalAsSource(choice.version); setChoice(null); setReady(true) }
            catch (e) { setMessage(e instanceof Error ? e.message : String(e)) }
            finally { setBusy(false) }
          })()}>使用本机数据覆盖云端</button>
          {message && <p className="mt-3 text-xs text-red-600">{message}</p>}
          <p className="mt-4 text-[11px] leading-5 text-neutral-400">建议先在原设备导出全量备份。此选择只影响首次同步，不会删除本机备份文件。</p>
        </div>
      </div>
    )
  }

  if (!ready) return <Screen title="同步尚未完成" detail={message || '请检查网络连接和 Supabase 配置后重试。'} />

  return (
    <>
      {children}
      {liveConflict && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-neutral-900">两台设备的数据有冲突</h2>
            <p className="mt-2 text-sm leading-6 text-neutral-600">另一台设备已经更新了云端计划，而本机也有尚未同步的修改。为防止丢失，请选择保留哪一份。</p>
            <p className="mt-2 text-xs text-neutral-400">云端版本：{liveConflict.version}</p>
            <button className="mt-4 w-full rounded-lg bg-indigo-600 py-3 text-sm font-medium text-white" onClick={() => void (async () => {
              setBusy(true); setMessage('')
              try { await chooseCloudAsSource(liveConflict); window.location.reload() }
              catch (e) { setMessage(e instanceof Error ? e.message : String(e)) }
              finally { setBusy(false) }
            })()}>使用云端版本（覆盖本机未同步修改）</button>
            <button className="mt-2 w-full rounded-lg border border-neutral-200 py-3 text-sm font-medium text-neutral-700" onClick={() => void (async () => {
              setBusy(true); setMessage('')
              try { await chooseLocalAsSource(liveConflict.version); setLiveConflict(null) }
              catch (e) { setMessage(e instanceof Error ? e.message : String(e)) }
              finally { setBusy(false) }
            })()}>保留本机版本（覆盖云端）</button>
            {message && <p className="mt-3 text-xs text-red-600">{message}</p>}
          </div>
        </div>
      )}
    </>
  )
}


function Screen({ title, detail }: { title: string; detail: string }) {
  return <div className="flex min-h-screen items-center justify-center bg-neutral-100 px-6 text-center"><div><div className="text-lg font-semibold text-neutral-800">{title}</div><div className="mt-2 text-sm text-neutral-500">{detail}</div></div></div>
}
