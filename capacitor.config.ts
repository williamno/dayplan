import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.dayplan.app',
  appName: '日序',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
}

export default config
