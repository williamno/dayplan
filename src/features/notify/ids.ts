/** FNV-1a 32 位散列：把字符串实例 id 压成插件要求的 32 位整数通知 id */
export function fnv1a(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** slot 0=提前 1=准点 2=窗口开始 3=窗口结束前 */
export function notificationId(occurrenceId: string, slot: number): number {
  return (fnv1a(`${occurrenceId}#${slot}`) % 0x1fffffff) + 1
}
