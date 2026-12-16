import type { CapacitorConfig } from '@capacitor/cli'
const config: CapacitorConfig = {
  appId: 'com.maar.chat',
  appName: 'MAAR Chat',
  webDir: 'dist',
  android: { allowMixedContent: false },
}
export default config
