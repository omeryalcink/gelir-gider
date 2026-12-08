import { KeyRound } from 'lucide-react'
import { useState } from 'react'
import { changePassword, checkPassword, trError } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { useStore } from '../store'
import { Sheet } from '../ui'

/** Ayarlar → Giriş güvenliği bölümü. */
export function SecuritySection() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="group-title">Giriş güvenliği</div>
      <div className="list">
        <button className="item" onClick={() => setOpen(true)}>
          <span className="ic">
            <KeyRound />
          </span>
          <span className="t">Şifreyi değiştir</span>
        </button>
      </div>
      {open && <PasswordSheet onClose={() => setOpen(false)} />}
    </>
  )
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useStore()
  const [cur, setCur] = useState('')
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setErr(null)
    if (p1.length < 6) return setErr('Yeni şifre en az 6 karakter olmalı.')
    if (p1 !== p2) return setErr('Yeni şifreler aynı değil.')
    setBusy(true)
    try {
      const { data } = await supabase!.auth.getUser()
      const email = data.user?.email
      if (!email || !(await checkPassword(email, cur))) throw new Error('Mevcut şifre yanlış.')
      await changePassword(p1)
      toast('Şifren değiştirildi')
      onClose()
    } catch (e) {
      setErr(trError(e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: '4px 4px 14px' }}>Şifreyi değiştir</h3>
      <input className="field" style={{ marginBottom: 10 }} type="password" autoComplete="current-password" placeholder="Mevcut şifre" value={cur} onChange={(e) => setCur(e.target.value)} />
      <input className="field" style={{ marginBottom: 10 }} type="password" autoComplete="new-password" placeholder="Yeni şifre" value={p1} onChange={(e) => setP1(e.target.value)} />
      <input className="field" type="password" autoComplete="new-password" placeholder="Yeni şifre (tekrar)" value={p2} onChange={(e) => setP2(e.target.value)} />
      {err && <div className="err">{err}</div>}
      <div className="btn-row">
        <button className="btn outline" onClick={onClose}>
          Vazgeç
        </button>
        <button className="btn primary" disabled={busy || !cur || !p1} onClick={() => void save()}>
          {busy ? '…' : 'Kaydet'}
        </button>
      </div>
    </Sheet>
  )
}
