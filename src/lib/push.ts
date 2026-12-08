// Bildirim aboneliği (Web Push). iPhone'da sadece ana ekrana eklenmiş uygulamada çalışır.
import { supabase, VAPID_PUBLIC_KEY } from './supabase'

export type PushState = 'on' | 'off' | 'denied' | 'not-installed' | 'unsupported' | 'no-server'

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function getPushState(): Promise<PushState> {
  if (isIOS() && !isStandalone()) return 'not-installed'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (!supabase || !VAPID_PUBLIC_KEY) return 'no-server'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

async function saveSubscription(sub: PushSubscription) {
  const j = sub.toJSON()
  const { error } = await supabase!.from('push_subscriptions').upsert(
    { endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, user_agent: navigator.userAgent },
    { onConflict: 'endpoint' },
  )
  if (error) throw error
}

export async function enablePush(): Promise<PushState> {
  const st = await getPushState()
  if (st === 'not-installed' || st === 'unsupported' || st === 'no-server' || st === 'denied') return st
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off'
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY!) })
  await saveSubscription(sub)
  return 'on'
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await supabase?.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  }
}

/** Uygulama her açıldığında aboneliği sunucuyla eşitle (iOS bazen yeniler). */
export async function refreshSubscription() {
  try {
    if ((await getPushState()) !== 'on') return
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) await saveSubscription(sub)
  } catch {
    /* sessiz */
  }
}

export async function testNotification() {
  const reg = await navigator.serviceWorker.ready
  await reg.showNotification('Gelir Gider', { body: 'Bildirimler çalışıyor 👍', icon: import.meta.env.BASE_URL + 'icon-192.png' })
}
