import { db, getActivePlan, getBlocksOfPlan } from '../../db'
import { validatePlanJson, type BlockDraft, type NormalizedPlan } from './schema'
import { ensureExpanded } from './expand'
import { addDaysStr, todayStr } from '../../lib/time'
import type { Block, ImportIssue, PlanMeta } from '../../types'

export type ImportMode = 'new' | 'merge' | 'replaceDay'

export interface ImportPreview {
  plan: NormalizedPlan
  issues: ImportIssue[]
  addedIds: string[]
  updatedIds: string[]
  keptIds: string[]
  affectedOccurrences: number
  mode: ImportMode
  replaceDate?: string
  blocked: boolean
}

export async function previewImport(
  text: string,
  mode: ImportMode,
  replaceDate?: string,
): Promise<ImportPreview> {
  const { plan, issues } = validatePlanJson(text)
  if (!plan) {
    return {
      plan: { meta: { name: '', version: 0, start: '', days: 0 }, blocks: [] },
      issues,
      addedIds: [],
      updatedIds: [],
      keptIds: [],
      affectedOccurrences: 0,
      mode,
      replaceDate,
      blocked: true,
    }
  }

  const active = await getActivePlan()
  const existing = active ? await getBlocksOfPlan(active.id) : []
  const existingMap = new Map(existing.map((b) => [b.id, b]))

  const addedIds: string[] = []
  const updatedIds: string[] = []
  for (const draft of plan.blocks) {
    const prev = existingMap.get(draft.id)
    if (!prev) addedIds.push(draft.id)
    else if (JSON.stringify(stripMeta(prev)) !== JSON.stringify(draft)) updatedIds.push(draft.id)
  }
  const keptIds = existing.filter((b) => !plan.blocks.some((d) => d.id === b.id)).map((b) => b.id)

  let affectedOccurrences = 0
  if (active && mode !== 'new') {
    const changed = new Set([...addedIds, ...updatedIds])
    const from = mode === 'replaceDay' && replaceDate ? replaceDate : todayStr()
    const to = mode === 'replaceDay' && replaceDate ? replaceDate : addDaysStr(todayStr(), 14)
    affectedOccurrences = await db.occurrences
      .where('date')
      .between(from, to, true, true)
      .filter(
        (o) =>
          o.planId === active.id &&
          o.status === 'pending' &&
          !o.manualOverride &&
          (mode === 'replaceDay' ? true : changed.has(o.blockId)),
      )
      .count()
  }

  return {
    plan,
    issues,
    addedIds,
    updatedIds,
    keptIds,
    affectedOccurrences,
    mode,
    replaceDate,
    blocked: issues.some((i) => i.level === 'error'),
  }
}

function stripMeta(block: Block): BlockDraft {
  const copy: Record<string, unknown> = { ...block }
  delete copy.pk
  delete copy.planId
  return copy as unknown as BlockDraft
}

/** 真正落库。调用前必须确认 preview.blocked === false */
export async function commitImport(preview: ImportPreview): Promise<{ planId: string; expanded: number }> {
  if (preview.blocked) throw new Error('存在校验错误，不能导入')

  const now = Date.now()
  const active = await getActivePlan()

  if (preview.mode === 'new' || !active) {
    if (active) {
      await db.plans.update(active.id, { archived: 1 })
      // 旧计划只清掉未来未完成的，历史记录保留
      const stale = await db.occurrences
        .where('date')
        .aboveOrEqual(todayStr())
        .filter((o) => o.planId === active.id && o.status === 'pending')
        .toArray()
      await db.occurrences.bulkDelete(stale.map((o) => o.id))
    }

    const planId = `plan_${now}`
    const meta: PlanMeta = {
      id: planId,
      name: preview.plan.meta.name,
      version: preview.plan.meta.version,
      start: preview.plan.meta.start,
      days: preview.plan.meta.days,
      importedAt: now,
      rawJson: JSON.stringify(preview.plan),
      archived: 0,
    }
    await db.plans.put(meta)
    await db.blocks.bulkPut(
      preview.plan.blocks.map((b) => ({ ...b, pk: `${planId}::${b.id}`, planId })),
    )
    const expanded = await ensureExpanded()
    return { planId, expanded }
  }

  // 合并 / 替换某天：沿用当前 planId，保证历史实例的关联不断
  await db.plans.update(active.id, {
    name: preview.plan.meta.name,
    version: preview.plan.meta.version,
    start: active.start,
    days: Math.max(active.days, preview.plan.meta.days),
    importedAt: now,
    rawJson: JSON.stringify(preview.plan),
  })

  await db.blocks.bulkPut(
    preview.plan.blocks.map((b) => ({ ...b, pk: `${active.id}::${b.id}`, planId: active.id })),
  )

  const changed = new Set([...preview.addedIds, ...preview.updatedIds])
  const from = preview.mode === 'replaceDay' && preview.replaceDate ? preview.replaceDate : todayStr()
  const to =
    preview.mode === 'replaceDay' && preview.replaceDate
      ? preview.replaceDate
      : addDaysStr(todayStr(), 14)

  const toRebuild = await db.occurrences
    .where('date')
    .between(from, to, true, true)
    .filter(
      (o) =>
        o.planId === active.id &&
        o.status === 'pending' &&
        !o.manualOverride &&
        (preview.mode === 'replaceDay' ? true : changed.has(o.blockId)),
    )
    .toArray()

  await db.occurrences.bulkDelete(toRebuild.map((o) => o.id))
  const expanded = await ensureExpanded()
  return { planId: active.id, expanded }
}

/** 导出当前计划（可直接再导入） */
export async function exportCurrentPlan(): Promise<string> {
  const plan = await getActivePlan()
  if (!plan) return ''
  const blocks = await getBlocksOfPlan(plan.id)
  return JSON.stringify(
    {
      plan: { name: plan.name, version: plan.version, start: plan.start, days: plan.days },
      blocks: blocks.map(stripMeta),
    },
    null,
    2,
  )
}

/** 全量备份：计划 + 实例 + 记录 + 设置，可完整还原 */
export async function exportAllData(): Promise<string> {
  const [plans, blocks, occurrences, logs, settings] = await Promise.all([
    db.plans.toArray(),
    db.blocks.toArray(),
    db.occurrences.toArray(),
    db.logs.toArray(),
    db.settings.toArray(),
  ])
  return JSON.stringify({ exportedAt: Date.now(), plans, blocks, occurrences, logs, settings }, null, 2)
}

export async function importAllData(text: string): Promise<void> {
  const data = JSON.parse(text)
  await db.transaction('rw', [db.plans, db.blocks, db.occurrences, db.logs, db.settings], async () => {
    await Promise.all([
      db.plans.clear(),
      db.blocks.clear(),
      db.occurrences.clear(),
      db.logs.clear(),
      db.settings.clear(),
    ])
    if (data.plans) await db.plans.bulkPut(data.plans)
    if (data.blocks) await db.blocks.bulkPut(data.blocks)
    if (data.occurrences) await db.occurrences.bulkPut(data.occurrences)
    if (data.logs) await db.logs.bulkPut(data.logs)
    if (data.settings) await db.settings.bulkPut(data.settings)
  })
}
