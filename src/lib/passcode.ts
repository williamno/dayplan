/** 应用进入密码：纯本地校验，防止别人拿起手机直接翻计划 */
export const DEFAULT_PASSCODE = '788520'

/** FNV-1a：只用于挡一下，不做密码学强度承诺；足够避免明文存密码 */
export function hashPasscode(pin: string): string {
  const s = `dayplan:${pin.trim()}`
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}
