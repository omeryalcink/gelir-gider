import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Supabase ayarlı değilse uygulama "yerel mod"da çalışır (veriler sadece bu cihazda). */
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: true },
        // Çok zayıf bağlantıda istek sonsuza dek asılı kalmasın; süre dolunca çevrimdışı sayılır ve tekrar denenir.
        global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(20_000) }) },
      })
    : null

/** Supabase'in oturumu telefonda sakladığı yer (kütüphanenin varsayılan adı). */
const AUTH_KEY = url ? `sb-${new URL(url).hostname.split('.')[0]}-auth-token` : ''

/** Telefonda kayıtlı oturumun kullanıcısı. İnternet gerekmez: oturum süresi dolmuş olsa da kim olduğunu bilir. */
export function storedUserId(): string | null {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null')?.user?.id ?? null
  } catch {
    return null
  }
}

/** Çıkış yapar; internet olmasa da bu cihazdaki oturumu siler. */
export async function signOut(): Promise<void> {
  try {
    await supabase?.auth.signOut()
  } finally {
    if (AUTH_KEY) localStorage.removeItem(AUTH_KEY)
  }
}

export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
