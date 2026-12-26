import { getActivePlan, getBlocksOfPlan, getSettings, saveSettings } from '../../db'
import { validatePlanJson } from './schema'
import { commitImport, previewImport } from './importer'

/** 计划内容指纹：版本号相同但内容变了（常见于重复导入/手工改 JSON）也能识别出来 */
function fingerprint(items: { title: string; date?: string; start?: string; duration?: number }[]) {
  return items
    .map((b) => `${b.title}|${b.date ?? ''}|${b.start ?? ''}|${b.duration ?? ''}`)
    .sort()
    .join('~')
}

export interface UpdateResult {
  status: 'no-source' | 'up-to-date' | 'updated' | 'error'
  message: string
}

/**
 * 从计划源（GitHub raw / Gist / 任意静态 JSON）拉取最新计划。
 * 只有当远端 version 大于本地时才合并，避免把本地手改的内容冲掉。
 */
const FALLBACK_SOURCE = 'https://raw.githubusercontent.com/williamno/dayplan/main/plan.json'

export async function checkPlanSource(): Promise<UpdateResult> {  const settings = await getSettings()
  const url = settings.planSourceUrl?.trim()
  if (!url) return { status: 'no-source', message: '还没设置计划源地址' }

  const withBust = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`

  const read = async (u: string) => {
    const res = await fetch(u, { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  }

  try {
    // 自建服务器不可达时，自动退回 GitHub raw，保证计划永远拉得到
    let text: string
    try {
      text = await read(withBust)
    } catch (e) {
      if (url === FALLBACK_SOURCE) throw e
      text = await read(`${FALLBACK_SOURCE}?t=${Date.now()}`)
    }

    const { plan, issues } = validatePlanJson(text)
    if (!plan) {
      const first = issues.find((i) => i.level === 'error')
      throw new Error(first ? first.message : '计划格式不正确')
    }

    const active = await getActivePlan()
    // 同名视为同一份计划的迭代，走合并；换了名字说明是另一份计划，整份启用
    const samePlan = !!active && active.name === plan.meta.name
    if (active && samePlan && plan.meta.version <= active.version) {
      // 版本号没涨时，再比一次内容：内容一致才算真的最新
      const localBlocks = await getBlocksOfPlan(active.id)
      const same = fingerprint(localBlocks) === fingerprint(plan.blocks ?? [])
      if (same) {
        await saveSettings({ lastPlanCheckAt: Date.now(), lastPlanMessage: `已是最新 v${active.version}` })
        return { status: 'up-to-date', message: `已是最新 v${active.version}` }
      }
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
