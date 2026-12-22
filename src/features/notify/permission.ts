import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'

export interface PermissionReport {
  native: boolean
  notifications: 'granted' | 'denied' | 'prompt' | 'unsupported'
  exactAlarm: 'granted' | 'denied' | 'unsupported'
}

export const isNative = (): boolean => Capacitor.isNativePlatform()

export async function readPermissions(): Promise<PermissionReport> {
  if (!isNative()) {
    return { native: false, notifications: 'unsupported', exactAlarm: 'unsupported' }
  }

  let notifications: PermissionReport['notifications'] = 'prompt'
  try {
    const res = await LocalNotifications.checkPermissions()
    notifications = res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'prompt'
  } catch {
    notifications = 'unsupported'
  }

  let exactAlarm: PermissionReport['exactAlarm'] = 'unsupported'
  try {
    const plugin = LocalNotifications as unknown as {
      checkExactNotificationSetting?: () => Promise<{ exact_alarm: string }>
    }
    if (plugin.checkExactNotificationSetting) {
      const res = await plugin.checkExactNotificationSetting()
      exactAlarm = res.exact_alarm === 'granted' ? 'granted' : 'denied'
    }
  } catch {
    exactAlarm = 'unsupported'
  }

  return { native: true, notifications, exactAlarm }
}

export async function askNotificationPermission(): Promise<void> {
  if (!isNative()) return
  try {
    await LocalNotifications.requestPermissions()
  } catch (e) {
    console.warn(e)
  }
}

/** 跳系统「闹钟和提醒」设置页 */
export async function openExactAlarmSettings(): Promise<void> {
  if (!isNative()) return
  try {
    const plugin = LocalNotifications as unknown as {
      changeExactNotificationSetting?: () => Promise<void>
    }
    if (plugin.changeExactNotificationSetting) await plugin.changeExactNotificationSetting()
  } catch (e) {
    console.warn(e)
  }
}

/** 60 秒后响一次，用来当场验证配置是否真的生效 */
export async function scheduleTestNotification(seconds = 60): Promise<void> {
  if (!isNative()) return
  await LocalNotifications.schedule({
    notifications: [
      {
        id: 999999,
        title: '测试提醒',
        body: '如果你看到这条，说明到点提醒是通的',
        schedule: { at: new Date(Date.now() + seconds * 1000), allowWhileIdle: true },
      },
    ],
  })
}
