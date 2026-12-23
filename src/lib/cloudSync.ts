import { getSupabase } from './supabase'
import { db } from '../db'
import { isApplyingCloudSnapshot, setApplyingCloudSnapshot } from './syncGuard'
import { previewImport, commitImport } from '../features/plan/importer'
import type { Block, DayLog, Occurrence, PlanMeta, Settings } from '../types'

const VERSION_KEY = 'dayplan.cloud.version'
const READY_KEY = 'dayplan.cloud.ready'
const DIRTY_KEY = 'dayplan.cloud.dirty'
const TABLES = [db.plans, db.blocks, db.occurrences, db.logs, db.settings] as const

export interface DayPlanSnapshot {
  schemaVersion: 1
  exportedAt: number
  plans: PlanMeta[]
  blocks: Block[]
  occurrences: Occurrence[]
  logs: DayLog[]
  settings: Settings[]
}

export interface CloudRow {
  version: number
  snapshot: DayPlanSnapshot | Record<string, never>
  updated_at: string
}

export type BootstrapResult =
  | { status: 'ready'; version: number; message: string }
  | { status: 'choose-source'; version: number; localHasData: boolean; cloudHasData: boolean; remote: CloudRow | null }
  | { status: 'not-configured' }

function hasLocalData(snapshot: DayPlanSnapshot): boolean {
  return snapshot.plans.length > 0 || snapshot.blocks.length > 0 || snapshot.occurrences.length > 0
}

export async function readLocalSnapshot(): Promise<DayPlanSnapshot> {
  const [plans, blocks, occurrences, logs, settings] = await Promise.all([
    db.plans.toArray(), db.blocks.toArray(), db.occurrences.toArray(), db.logs.toArray(), db.settings.toArray(),
  ])
  return { schemaVersion: 1, exportedAt: Date.now(), plans, blocks, occurrences, logs, settings }
}

async function applySnapshot(snapshot: DayPlanSnapshot): Promise<void> {
  setApplyingCloudSnapshot(true)
  try {
    await db.transaction('rw', [...TABLES], async () => {
      await Promise.all(TABLES.map((table) => table.clear()))
      if (snapshot.plans?.length) await db.plans.bulkPut(snapshot.plans)
      if (snapshot.blocks?.length) await db.blocks.bulkPut(snapshot.blocks)
      if (snapshot.occurrences?.length) await db.occurrences.bulkPut(snapshot.occurrences)
      if (snapshot.logs?.length) await db.logs.bulkPut(snapshot.logs)
      if (snapshot.settings?.length) await db.settings.bulkPut(snapshot.settings)
    })
  } finally {
    setApplyingCloudSnapshot(false)
  }
}

async function readRemote(): Promise<CloudRow | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const { data, error } = await supabase.from('dayplan_snapshots').select('version,snapshot,updated_at').maybeSingle()
  if (error) throw error
  return data as CloudRow | null
}

async function writeRemote(snapshot: DayPlanSnapshot, expectedVersion: number): Promise<{ saved: boolean; version: number; snapshot: DayPlanSnapshot }> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('尚未配置云同步')
  const { data, error } = await supabase.rpc('save_dayplan_snapshot', {
    p_expected_version: expectedVersion,
    p_snapshot: snapshot,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  return {
    saved: Boolean(row?.saved),
    version: Number(row?.current_version ?? expectedVersion),
    snapshot: row?.current_snapshot as DayPlanSnapshot,
  }
}

function markReady(version: number) {
  localStorage.setItem(VERSION_KEY, String(version))
  localStorage.setItem(READY_KEY, '1')
  localStorage.removeItem(DIRTY_KEY)
}

export async function initializeCloudSync(): Promise<BootstrapResult> {
  if (!getSupabase()) return { status: 'not-configured' }
  let [local, remote] = await Promise.all([readLocalSnapshot(), readRemote()])
  let localData = hasLocalData(local)
  const cloudData = Boolean(remote && remote.version > 0 && hasLocalData(remote.snapshot as DayPlanSnapshot))

  // First login on a brand-new account/device: seed the bundled 90-day plan only
  // when neither this device nor the cloud already has user data. Never overwrite
  // an existing cloud snapshot or a plan already created by the user.
  if (!localData && !cloudData) {
    const response = await fetch(`${import.meta.env.BASE_URL}sample-plan.json`, { cache: 'no-store' })
    if (!response.ok) throw new Error(`内置90天计划读取失败：HTTP ${response.status}`)
    const source = await response.text()
    const preview = await previewImport(source, 'new')
    if (preview.blocked) throw new Error('内置90天计划校验失败，暂不能初始化')
    await commitImport(preview)
    local = await readLocalSnapshot()
    localData = hasLocalData(local)
  }
  const alreadyLinked = localStorage.getItem(READY_KEY) === '1'

  if (remote && remote.version > 0 && !alreadyLinked && localData && cloudData) {
    return { status: 'choose-source', version: remote.version, localHasData: true, cloudHasData: true, remote }
  }

  if (remote && remote.version > 0 && cloudData && !localData) {
    await applySnapshot(remote.snapshot as DayPlanSnapshot)
    markReady(remote.version)
    return { status: 'ready', version: remote.version, message: '已从云端恢复计划' }
  }

  if (remote && remote.version > 0 && !alreadyLinked && cloudData) {
    return { status: 'choose-source', version: remote.version, localHasData: localData, cloudHasData: true, remote }
  }

  const expected = remote?.version ?? 0
  const result = await writeRemote(local, expected)
  if (!result.saved) {
    return { status: 'choose-source', version: result.version, localHasData: localData, cloudHasData: true, remote: { version: result.version, snapshot: result.snapshot, updated_at: '' } }
  }
  markReady(expected + 1)
  return { status: 'ready', version: expected + 1, message: '云端同步已启用' }
}

export async function chooseLocalAsSource(remoteVersion: number): Promise<void> {
  const local = await readLocalSnapshot()
  const result = await writeRemote(local, remoteVersion)
  if (!result.saved) throw new Error('云端数据刚刚发生变化，请重新选择同步方向')
  markReady(result.version)
}

export async function chooseCloudAsSource(remote: CloudRow): Promise<void> {
  await applySnapshot(remote.snapshot as DayPlanSnapshot)
  markReady(remote.version)
}

let syncTimer: ReturnType<typeof setTimeout> | undefined
let syncing = false
let queued = false

export async function syncLocalToCloud(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || localStorage.getItem(READY_KEY) !== '1' || isApplyingCloudSnapshot()) return
  if (syncing) { queued = true; return }
  syncing = true
  try {
    const remote = await readRemote()
    const expected = Number(localStorage.getItem(VERSION_KEY) ?? '0')
    if (remote && remote.version > expected) {
      window.dispatchEvent(new CustomEvent('dayplan:sync-conflict', { detail: { remoteVersion: remote.version } }))
      return
    }
    const result = await writeRemote(await readLocalSnapshot(), remote?.version ?? 0)
    if (!result.saved) {
      window.dispatchEvent(new CustomEvent('dayplan:sync-conflict', { detail: { remoteVersion: result.version } }))
      return
    }
    markReady(result.version)
    window.dispatchEvent(new CustomEvent('dayplan:sync-success', { detail: { version: result.version } }))
  } catch (error) {
    window.dispatchEvent(new CustomEvent('dayplan:sync-error', { detail: { message: error instanceof Error ? error.message : String(error) } }))
  } finally {
    syncing = false
    if (queued) { queued = false; scheduleCloudSync() }
  }
}

export function scheduleCloudSync(): void {
  if (isApplyingCloudSnapshot()) return
  if (syncTimer) clearTimeout(syncTimer)
  syncTimer = setTimeout(() => { void syncLocalToCloud() }, 1200)
}

export function attachCloudSyncListeners(): () => void {
  const listener = () => scheduleCloudSync()
  window.addEventListener('dayplan:local-change', listener)
  return () => window.removeEventListener('dayplan:local-change', listener)
}

export async function refreshFromCloud(): Promise<{ changed: boolean; version: number }> {
  const remote = await readRemote()
  if (!remote) return { changed: false, version: 0 }
  const localVersion = Number(localStorage.getItem(VERSION_KEY) ?? '0')
  if (remote.version <= localVersion) return { changed: false, version: localVersion }
  await applySnapshot(remote.snapshot as DayPlanSnapshot)
  markReady(remote.version)
  return { changed: true, version: remote.version }
}

export async function attachCloudRealtime(onUpdated: () => void): Promise<() => void> {
  const supabase = getSupabase()
  if (!supabase) return () => undefined
  const { data } = await supabase.auth.getUser()
  const userId = data.user?.id
  if (!userId) return () => undefined
  const channel = supabase.channel('dayplan-private-sync')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'dayplan_snapshots',
      filter: `user_id=eq.${userId}`,
    }, () => {
      void refreshFromCloud().then((result) => {
        if (result.changed) onUpdated()
      }).catch((error) => {
        window.dispatchEvent(new CustomEvent('dayplan:sync-error', { detail: { message: error instanceof Error ? error.message : String(error) } }))
      })
    })
    .subscribe()
  return () => { void supabase.removeChannel(channel) }
}

export async function getCloudSnapshot(): Promise<CloudRow | null> {
  return readRemote()
}
