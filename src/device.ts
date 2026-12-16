import { isNativeApp } from './push'

// A random id kept on this device. Sign-ins from an id the account has not used before trigger the "new device" notice.
export function deviceId(): string {
  try {
    let d = localStorage.getItem('maar_device')
    if (!d) { d = crypto.randomUUID(); localStorage.setItem('maar_device', d) }
    return d
  } catch { return 'unknown' }
}

export function deviceLabel(): string {
  if (isNativeApp) return 'the Android app'
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'a browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown device'
  return `${browser} on ${os}`
}
