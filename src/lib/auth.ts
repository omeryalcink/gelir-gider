// Giriş güvenliği: iki adımlı doğrulama (iPhone Şifreler uygulamasının ürettiği 6 haneli kod) ve şifre işlemleri.
import { createClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** Oturum açıkken iki adımlı kod istenmesi gerekiyor mu? */
export async function needsSecondStep(): Promise<boolean> {
  const { data, error } = await supabase!.auth.mfa.getAuthenticatorAssuranceLevel()
  if (error) return false
  return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2'
}

export async function verifiedFactorId(): Promise<string | null> {
  const { data } = await supabase!.auth.mfa.listFactors()
  return data?.totp?.[0]?.id ?? null
}

/** Girilen 6 haneli kodla oturumu ikinci seviyeye yükseltir. */
export async function verifyCode(code: string): Promise<void> {
  const factorId = await verifiedFactorId()
  if (!factorId) throw new Error('İki adımlı doğrulama kurulu değil')
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') })
  if (error) throw new Error(trError(error.message))
}

export interface Enrollment {
  factorId: string
  uri: string
  secret: string
  qr: string
}

/** Yeni kod kurulumu başlatır (yarım kalmış eski kurulumları temizler). */
export async function startEnroll(): Promise<Enrollment> {
  const sb = supabase!
  const { data: list } = await sb.auth.mfa.listFactors()
  for (const f of list?.all ?? []) {
    if (f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id })
  }
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'iPhone ' + Date.now(), issuer: 'Gelir Gider' })
  if (error) throw new Error(trError(error.message))
  return { factorId: data.id, uri: data.totp.uri, secret: data.totp.secret, qr: data.totp.qr_code }
}

export async function finishEnroll(factorId: string, code: string): Promise<void> {
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') })
  if (error) throw new Error(trError(error.message))
}

export async function disableSecondStep(): Promise<void> {
  const id = await verifiedFactorId()
  if (!id) return
  const { error } = await supabase!.auth.mfa.unenroll({ factorId: id })
  if (error) throw new Error(trError(error.message))
}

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
  if (/invalid.*(totp|code)|Invalid TOTP|code.*invalid/i.test(m)) return 'Kod yanlış ya da süresi geçti. Yeni kodu dene.'
  if (/rate limit|too many/i.test(m)) return 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar dene.'
  if (/same.*password|different from the old/i.test(m)) return 'Yeni şifre eskisiyle aynı olamaz.'
  if (/aal2|insufficient/i.test(m)) return 'Bu işlem için önce iki adımlı kodu girmelisin.'
  return m
}
