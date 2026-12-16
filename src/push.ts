import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './supabase'

export const isNativeApp = Capacitor.isNativePlatform()

// Only runs inside the Android app, and only when the build includes Firebase config (VITE_PUSH_ENABLED=true).
export async function initPush(onOpen: (conversationId: string) => void) {
  if (!isNativeApp || import.meta.env.VITE_PUSH_ENABLED !== 'true') return
  try {
    let perm = await PushNotifications.checkPermissions()
    if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions()
    if (perm.receive !== 'granted') return
    await PushNotifications.createChannel({ id: 'messages', name: 'Messages', importance: 4, vibration: true })
    await PushNotifications.createChannel({ id: 'calls', name: 'Calls', importance: 5, vibration: true, visibility: 1 })
    await PushNotifications.addListener('registration', t => { supabase.rpc('register_device', { t: t.value, p: 'android' }) })
    await PushNotifications.addListener('pushNotificationActionPerformed', a => {
      const id = a.notification.data?.conversation_id
      if (id) onOpen(id)
    })
    await PushNotifications.register()
  } catch { /* push is optional; the app works without it */ }
}
