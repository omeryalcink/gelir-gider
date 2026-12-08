import { KeyRound, ShieldCheck, Wallet } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { changePassword, sendResetLink, trError, verifyCode } from '../lib/auth'
import { supabase } from '../lib/supabase'

/**
 * Giriş ekranı. Aşamalar:
 * - in / up: e-posta + şifre ile giriş / kayıt
 * - code: iki adımlı doğrulama kodu (oturum açık ama kod bekleniyor)
 * - forgot: şifre sıfırlama bağlantısı iste
 * - recovery: sıfırlama bağlantısıyla gelindi, yeni şifre belirle
 */
export type AuthStage = 'in' | 'up' | 'code' | 'forgot' | 'recovery'

export function Auth({ stage: forced, onDone }: { stage?: AuthStage; onDone?: () => void }) {
  const [mode, setMode] = useState<AuthStage>('in')
  // Kod ve yeni şifre aşamalarını uygulama belirler; diğerleri bu ekranın içinde değişir.
  const stage = forced ?? mode
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const go = (m: AuthStage) => {
    setMode(m)
    setErr(null)
    setInfo(null)
  }

  const run = async (fn: () => Promise<void>) => {
    setErr(null)
    setInfo(null)
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setErr(trError(e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (stage === 'in')
      void run(async () => {
        const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password: pass })
        if (error) throw error
        // Kod gerekiyorsa uygulama bu ekranı "code" aşamasıyla yeniden gösterir.
      })
    else if (stage === 'up')
      void run(async () => {
        const { data, error } = await supabase!.auth.signUp({
          email: email.trim(),
          password: pass,
          options: { emailRedirectTo: location.origin + import.meta.env.BASE_URL },
        })
        if (error) throw error
        if (!data.session) {
          go('in')
          setInfo('Hesap oluşturuldu. E-postana gelen onay bağlantısına dokun, sonra buradan giriş yap.')
        }
      })
    else if (stage === 'code')
      void run(async () => {
        await verifyCode(code)
        onDone?.()
      })
    else if (stage === 'forgot')
      void run(async () => {
        await sendResetLink(email)
        setInfo('Sıfırlama bağlantısı e-postana gönderildi. Bağlantıya dokun, açılan sayfada yeni şifreni belirle.')
      })
    else if (stage === 'recovery')
      void run(async () => {
        if (pass.length < 6) throw new Error('Şifre en az 6 karakter olmalı.')
        if (pass !== pass2) throw new Error('İki şifre aynı değil.')
        await changePassword(pass)
        setInfo('Şifren değiştirildi.')
        onDone?.()
      })
  }

  const title = {
    in: 'Gelir Gider',
    up: 'Hesap oluştur',
    code: 'Doğrulama kodu',
    forgot: 'Şifremi unuttum',
    recovery: 'Yeni şifre',
  }[stage]
  const text = {
    in: 'Hesabına giriş yap. Tüm kayıtların bulutta, hangi telefondan girersen gir aynen gelir.',
    up: 'Yeni hesap oluştur. Kayıtların bu hesapta saklanır.',
    code: 'iPhone Şifreler uygulamasındaki "Gelir Gider" kodunu yaz. Klavyenin üstünde öneri olarak da çıkar.',
    forgot: 'E-postanı yaz, şifre sıfırlama bağlantısı gönderelim.',
    recovery: 'Hesabın için yeni bir şifre belirle.',
  }[stage]

  return (
    <form className="auth" onSubmit={submit}>
      <div className="logo">{stage === 'code' ? <ShieldCheck size={34} /> : stage === 'in' || stage === 'up' ? <Wallet size={34} /> : <KeyRound size={34} />}</div>
      <h1>{title}</h1>
      <p>{text}</p>

      {(stage === 'in' || stage === 'up' || stage === 'forgot') && (
        <input className="field" type="email" autoComplete="username" placeholder="E-posta" value={email} onChange={(e) => setEmail(e.target.value)} required />
      )}
      {(stage === 'in' || stage === 'up' || stage === 'recovery') && (
        <input
          className="field"
          type="password"
          autoComplete={stage === 'in' ? 'current-password' : 'new-password'}
          placeholder={stage === 'recovery' ? 'Yeni şifre' : 'Şifre'}
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          required
          minLength={6}
        />
      )}
      {stage === 'recovery' && (
        <input className="field" type="password" autoComplete="new-password" placeholder="Yeni şifre (tekrar)" value={pass2} onChange={(e) => setPass2(e.target.value)} required />
      )}
      {stage === 'code' && (
        <input
          className="field"
          style={{ fontSize: 26, letterSpacing: 8, textAlign: 'center' }}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="••••••"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          autoFocus
          required
        />
      )}

      {err && <div className="err">{err}</div>}
      {info && <div className="small-note" style={{ color: 'var(--green)' }}>{info}</div>}

      <button className="btn primary block" disabled={busy || (stage === 'code' && code.length !== 6)}>
        {busy ? '…' : { in: 'Giriş yap', up: 'Hesap oluştur', code: 'Doğrula', forgot: 'Bağlantı gönder', recovery: 'Şifreyi kaydet' }[stage]}
      </button>

      {stage === 'in' && (
        <>
          <button type="button" className="btn block outline" onClick={() => go('up')}>
            Hesabın yok mu? Kayıt ol
          </button>
          <button type="button" className="link-btn" style={{ width: '100%', textAlign: 'center', marginTop: 8 }} onClick={() => go('forgot')}>
            Şifremi unuttum
          </button>
        </>
      )}
      {(stage === 'up' || stage === 'forgot') && (
        <button type="button" className="btn block outline" onClick={() => go('in')}>
          Girişe dön
        </button>
      )}
      {(stage === 'code' || stage === 'recovery') && (
        <button type="button" className="btn block outline" onClick={() => void supabase!.auth.signOut().then(() => location.reload())}>
          Vazgeç, çıkış yap
        </button>
      )}
    </form>
  )
}
