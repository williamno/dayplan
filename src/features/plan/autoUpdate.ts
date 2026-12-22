import { getActivePlan, getSettings, saveSettings } from '../../db'
import { validatePlanJson } from './schema'
import { commitImport, previewImport } from './importer'

export interface UpdateResult {
  status: 'no-source' | 'up-to-date' | 'updated' | 'error'
  message: string
}

/**
 * 从计划源（GitHub raw / Gist / 任意静态 JSON）拉取最新计划。
 * 只有当远端 version 大于本地时才合并，避免把本地手改的内容冲掉。
 */
export async function checkPlanSource(): Promise<UpdateResult> {
  const settings = await getSettings()
  const url = settings.planSourceUrl?.trim()
  if (!url) return { status: 'no-source', message: '还没设置计划源地址' }

  const withBust = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`

  try {
    const res = await fetch(withBust, { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()

    const { plan, issues } = validatePlanJson(text)
    if (!plan) {
      const first = issues.find((i) => i.level === 'error')
      throw new Error(first ? first.message : '计划格式不正确')
    }

    const active = await getActivePlan()
    // 同名视为同一份计划的迭代，走合并；换了名字说明是另一份计划，整份启用
    const samePlan = !!active && active.name === plan.meta.name
    if (active && samePlan && plan.meta.version <= active.version) {
      await saveSettings({ lastPlanCheckAt: Date.now(), lastPlanMessage: `已是最新 v${active.version}` })
      return { status: 'up-to-date', message: `已是最新 v${active.version}` }
    }

    const preview = await previewImport(text, samePlan ? 'merge' : 'new')
    if (preview.blocked) throw new Error('远端计划校验未通过')
    const result = await commitImport(preview)

    const message = samePlan
      ? `已更新到 v${plan.meta.version}，重建 ${result.expanded} 条日程`
      : `已切换到新计划「${plan.meta.name}」，重建 ${result.expanded} 条日程`
    await saveSettings({ lastPlanCheckAt: Date.now(), lastPlanMessage: message })
    return { status: 'updated', message }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    await saveSettings({ lastPlanCheckAt: Date.now(), lastPlanMessage: `拉取失败：${message}` })
    return { status: 'error', message }
  }
}
