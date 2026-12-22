/**
 * 幂等地准备 Android 工程：
 * 1. 没有 android/ 就执行 cap add android
 * 2. 把「到点必须准」需要的权限补进 AndroidManifest.xml（已存在则跳过）
 *
 * 这样仓库里不必提交 android/ 目录，CI 也能每次从零构建。
 */
import { execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const MANIFEST = 'android/app/src/main/AndroidManifest.xml'
// 固定调试签名：Gradle 默认从 ~/.android/debug.keystore 取签名，
// 换掉它以后每次构建签名一致，手机可以直接覆盖升级，不用先卸载。
const FIXED_KEYSTORE = 'keystore/debug.keystore'

const PERMISSIONS = [
  ['android.permission.POST_NOTIFICATIONS', 'Android 13+ 通知权限'],
  ['android.permission.SCHEDULE_EXACT_ALARM', '精确闹钟：到点必须准'],
  ['android.permission.RECEIVE_BOOT_COMPLETED', '重启后恢复提醒'],
  ['android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', '引导用户关闭电池优化'],
  ['android.permission.VIBRATE', '震动'],
  ['android.permission.WAKE_LOCK', '唤醒'],
]

if (!existsSync('android')) {
  console.log('未找到 android 目录，执行 cap add android…')
  execSync('npx cap add android', { stdio: 'inherit' })
}

if (existsSync(FIXED_KEYSTORE)) {
  const target = join(homedir(), '.android', 'debug.keystore')
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(FIXED_KEYSTORE, target)
  console.log('已启用固定调试签名')
}

let manifest = readFileSync(MANIFEST, 'utf8')

const missing = PERMISSIONS.filter(([name]) => !manifest.includes(name))
if (missing.length > 0) {
  const block = missing
    .map(([name, note]) => `    <!-- ${note} -->\n    <uses-permission android:name="${name}" />`)
    .join('\n')
  manifest = manifest.replace(/(<\/manifest>)/, `${block}\n$1`)
  writeFileSync(MANIFEST, manifest)
  console.log(`已补充 ${missing.length} 条权限`)
} else {
  console.log('权限已齐备，跳过')
}
