import Dexie, { type Table } from 'dexie'
import { addDaysStr } from '../lib/time'
import { isApplyingCloudSnapshot } from '../lib/syncGuard'
import type {
  Block,
  DayLog,
  Occurrence,
  PlanMeta,
  ScheduledNotif,
  Settings,
} from '../types'

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  workFrom: '07:00',
  workTo: '22:30',
  bufferMinutes: 5,
  quietFrom: '22:30',
  quietTo: '07:00',
  meals: [
    { label: '午餐', from: '12:00', to: '13:00' },
    { label: '晚餐', from: '18:30', to: '19:30' },
  ],
  protection: [{ label: '睡眠', from: '23:00', to: '07:00' }],
  recommendationPausedUntil: 0,
  remindBeforeWindowEnd: false,
  lastBackupAt: 0,
  planSourceUrl: 'https://raw.githubusercontent.com/williamno/dayplan/main/plan.json',
  planAutoUpdate: true,
  lastPlanCheckAt: 0,
  lastPlanMessage: '',
  passcodeHash: '',
}

class DayPlanDB extends Dexie {
  plans!: Table<PlanMeta, string>
  blocks!: Table<Block, string>
  occurrences!: Table<Occurrence, string>
  logs!: Table<DayLog, string>
  scheduledNotifs!: Table<ScheduledNotif, number>
  settings!: Table<Settings, string>

  constructor() {
    super('dayplan')
    this.version(1).stores({
      plans: 'id, archived, importedAt',
      blocks: 'pk, planId, id',
      occurrences: 'id, planId, date, blockId, status, [date+status]',
      logs: 'date',
      scheduledNotifs: 'id, occurrenceId, at',
      settings: 'id',
    })
  }
}

export const db = new DayPlanDB()

export async function getSettings(): Promise<Settings> {
  const found = await db.settings.get('app')
  if (!found) {
    await db.settings.put(DEFAULT_SETTINGS)
    return { ...DEFAULT_SETTINGS }
  }
  return { ...DEFAULT_SETTINGS, ...found }
}

export async function saveSettings(patch: Partial<Settings>) {
  const current = await getSettings()
  await db.settings.put({ ...current, ...patch, id: 'app' })
}

export async function getActivePlan(): Promise<PlanMeta | undefined> {
  const plans = await db.plans.where('archived').equals(0).toArray()
  return plans.sort((a, b) => b.importedAt - a.importedAt)[0]
}

export async function getBlocksOfPlan(planId: string): Promise<Block[]> {
  return db.blocks.where('planId').equals(planId).toArray()
}

export async function getBlocksMap(planId: string): Promise<Map<string, Block>> {
  const blocks = await getBlocksOfPlan(planId)
  return new Map(blocks.map((b) => [b.id, b]))
}

/** 取某天及其前一天的实例（处理跨天任务） */
export async function getOccurrencesAround(date: string): Promise<Occurrence[]> {
  return db.occurrences.where('date').anyOf([addDaysStr(date, -1), date]).toArray()
}


// Any local mutation queues a debounced cloud snapshot sync. Notification rows remain device-local.
function notifyCloudOfLocalChange() {
  if (isApplyingCloudSnapshot() || typeof window === 'undefined') return
  window.dispatchEvent(new Event('dayplan:local-change'))
}

for (const table of [db.plans, db.blocks, db.occurrences, db.logs, db.settings]) {
  table.hook('creating', notifyCloudOfLocalChange)
  table.hook('updating', notifyCloudOfLocalChange)
  table.hook('deleting', notifyCloudOfLocalChange)
}
