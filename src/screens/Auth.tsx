import { Wallet } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

export function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setInfo(null)
    setBusy(true)
    try {
      if (mode === 'in') {
        const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password: pass })
        if (error) throw error
      } else {
        const { data, error } = await supabase!.auth.signUp({
          email: email.trim(),
          password: pass,
          options: { emailRedirectTo: location.origin + import.meta.env.BASE_URL },
        })
        if (error) throw error
        if (!data.session) {
          setInfo('Hesap oluşturuldu. E-postana gelen onay bağlantısına tıkla, sonra buradan giriş yap.')
          setMode('in')
        }
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      setErr(
        /Invalid login/i.test(m)
          ? 'E-posta ya da şifre hatalı.'
          : /not confirmed/i.test(m)
            ? 'E-postanı henüz onaylamadın. Gelen kutuna bak.'
            : /at least/i.test(m)
              ? 'Şifre en az 6 karakter olmalı.'
              : /already registered/i.test(m)
                ? 'Bu e-postayla zaten hesap var, giriş yap.'
                : m,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="auth" onSubmit={submit}>
      <div className="logo">
        <Wallet size={34} />
      </div>
      <h1>Gelir Gider</h1>
      <p>{mode === 'in' ? 'Hesabına giriş yap. Tüm kayıtların bulutta, hangi telefondan girersen gir aynen gelir.' : 'Yeni hesap oluştur. Kayıtların bu hesapta saklanır.'}</p>
      <input className="field" type="email" autoComplete="email" placeholder="E-posta" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input
        className="field"
        type="password"
        autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        placeholder="Şifre"
        value={pass}
        onChange={(e) => setPass(e.target.value)}
        required
        minLength={6}
      />
      {err && <div className="err">{err}</div>}
      {info && <div className="small-note" style={{ color: 'var(--green)' }}>{info}</div>}
      <button className="btn primary block" disabled={busy}>
        {busy ? '…' : mode === 'in' ? 'Giriş yap' : 'Hesap oluştur'}
      </button>
      <button type="button" className="btn block outline" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'Hesabın yok mu? Kayıt ol' : 'Zaten hesabım var'}
      </button>
    </form>
  )
}
