// Şifre işlemleri: mevcut şifre kontrolü, değiştirme, sıfırlama.
import { createClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** Mevcut şifreyi, açık oturumu bozmadan ayrı bir bağlantıyla kontrol eder. */
export async function checkPassword(email: string, password: string): Promise<boolean> {
  const url = import.meta.env.VITE_SUPABASE_URL as string
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string
  const tmp = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'gg-check' } })
  const { error } = await tmp.auth.signInWithPassword({ email, password })
  if (!error) await tmp.auth.signOut({ scope: 'local' })
  return !error
}

export async function changePassword(newPassword: string): Promise<void> {
  const { error } = await supabase!.auth.updateUser({ password: newPassword })
  if (error) throw new Error(trError(error.message))
}

export async function sendResetLink(email: string): Promise<void> {
  const { error } = await supabase!.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: location.origin + import.meta.env.BASE_URL,
  })
  if (error) throw new Error(trError(error.message))
}

export function trError(m: string): string {
  if (/Invalid login/i.test(m)) return 'E-posta ya da şifre hatalı.'
  if (/not confirmed/i.test(m)) return 'E-postanı henüz onaylamadın. Gelen kutuna bak.'
  if (/at least/i.test(m) || /weak/i.test(m)) return 'Şifre en az 6 karakter olmalı.'
  if (/already registered/i.test(m)) return 'Bu e-postayla zaten hesap var, giriş yap.'
  if (/rate limit|too many/i.test(m)) return 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar dene.'
  if (/same.*password|different from the old/i.test(m)) return 'Yeni şifre eskisiyle aynı olamaz.'
  return m
}
