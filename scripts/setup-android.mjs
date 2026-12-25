/**
 * 幂等地准备 Android 工程：
 * 1. 没有 android/ 就执行 cap add android
 * 2. 把「到点必须准」需要的权限补进 AndroidManifest.xml（已存在则跳过）
 * 3. 指定固定调试签名，保证每次构建签名一致，手机可覆盖升级
 *
 * 这样仓库里不必提交 android/ 目录，CI 也能每次从零构建。
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const MANIFEST = 'android/app/src/main/AndroidManifest.xml'
const GRADLE = 'android/app/build.gradle'
// 固定调试签名：不指定的话 Gradle 每次用临时生成的 debug key，
// 签名一变手机就装不上，必须先卸载。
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
  let gradle = readFileSync(GRADLE, 'utf8')
  if (!gradle.includes('signingConfigs')) {
    gradle = gradle.replace(
      /(\n\s*buildTypes\s*\{)/,
      `
    signingConfigs {
        debug {
            storeFile file('../../${FIXED_KEYSTORE}')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
$1`,
    )
    writeFileSync(GRADLE, gradle)
    console.log('已写入固定调试签名配置')
  } else {
    console.log('签名配置已存在，跳过')
  }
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

// 自建服务器没有域名和证书，计划源是 http://IP/plan.json，
// Android 9+ 默认禁止明文 HTTP，这里放开（个人自用包，可接受）
if (!manifest.includes('usesCleartextTraffic')) {
  manifest = manifest.replace(
    /<application\b/,
    '<application\n        android:usesCleartextTraffic="true"',
  )
  writeFileSync(MANIFEST, manifest)
  console.log('已允许明文 HTTP（自建服务器场景）')
}
