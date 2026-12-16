import { Capacitor, registerPlugin } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './supabase'

export const isNativeApp = Capacitor.isNativePlatform()

// Runs only inside the Android app, and only when the build includes Firebase config (VITE_PUSH_ENABLED=true).
// Any failure is shown to the user and logged to the client_errors table so it can be diagnosed.
export async function initPush(onOpen: (conversationId: string) => void, onError?: (msg: string) => void) {
  if (!isNativeApp || import.meta.env.VITE_PUSH_ENABLED !== 'true') return
  const log = (area: string, message: unknown) => {
    const text = typeof message === 'string' ? message : JSON.stringify(message)
    supabase.from('client_errors').insert({ area, message: text.slice(0, 900) }).then(() => {})
    onError?.(`Notifications problem (${area}): ${text.slice(0, 160)}`)
  }
  try {
    let perm = await PushNotifications.checkPermissions()
    if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions()
    if (perm.receive !== 'granted') return log('permission', 'Notifications are turned off for MAAR Chat in Android settings.')
    await PushNotifications.createChannel({ id: 'messages', name: 'Messages', importance: 4, vibration: true })
    await PushNotifications.addListener('registration', async t => {
      const { error } = await supabase.rpc('register_device', { t: t.value, p: 'android' })
      if (error) log('register_device', error.message)
    })
    await PushNotifications.addListener('registrationError', e => log('firebase registration', e))
    await PushNotifications.addListener('pushNotificationActionPerformed', a => {
      const id = a.notification.data?.conversation_id
      if (id) onOpen(id)
    })
    await PushNotifications.register()
  } catch (e) { log('push init', (e as Error)?.message ?? String(e)) }
}

// Set by the native call screen when the user answers a call while the app was closed or locked.
const CallBridge = registerPlugin<{ getPending(): Promise<{ conversation_id?: string; video?: boolean }> }>('CallBridge')
export async function answeredCall(): Promise<{ conversation_id: string; video: boolean } | null> {
  if (!isNativeApp) return null
  try {
    const r = await CallBridge.getPending()
    return r.conversation_id ? { conversation_id: r.conversation_id, video: !!r.video } : null
  } catch { return null }
}
