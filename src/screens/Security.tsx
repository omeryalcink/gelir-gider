import { KeyRound, ShieldCheck, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { changePassword, checkPassword, disableSecondStep, finishEnroll, startEnroll, trError, verifiedFactorId, type Enrollment } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { useStore } from '../store'
import { Confirm, Sheet } from '../ui'

/** Ayarlar → Giriş güvenliği bölümü. */
export function SecuritySection() {
  const [twoStep, setTwoStep] = useState<boolean | null>(null)
  const [open, setOpen] = useState<'enroll' | 'password' | 'disable' | null>(null)
  const { toast } = useStore()

  const refresh = () => void verifiedFactorId().then((id) => setTwoStep(!!id))
  useEffect(refresh, [])

  return (
    <>
      <div className="group-title">Giriş güvenliği</div>
      <div className="list">
        <button className="item" onClick={() => setOpen(twoStep ? 'disable' : 'enroll')}>
          <span className="ic" style={twoStep ? { background: 'var(--green)' } : undefined}>
            <ShieldCheck />
          </span>
          <span className="t">
            İki adımlı doğrulama
            <small>
              {twoStep === null
                ? '…'
                : twoStep
                  ? 'Açık. Girişte şifreden sonra iPhone Şifreler uygulamasındaki kod istenir.'
                  : 'Kapalı. Açarsan şifreni bilen biri, telefonundaki kod olmadan giremez.'}
            </small>
          </span>
          <span className="v">{twoStep ? 'Açık' : 'Aç'}</span>
        </button>
        <button className="item" onClick={() => setOpen('password')}>
          <span className="ic">
            <KeyRound />
          </span>
          <span className="t">Şifreyi değiştir</span>
        </button>
      </div>

      {open === 'enroll' && (
        <EnrollSheet
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null)
            refresh()
            toast('İki adımlı doğrulama açıldı')
          }}
        />
      )}
      {open === 'password' && <PasswordSheet onClose={() => setOpen(null)} />}
      {open === 'disable' && (
        <Confirm
          title="İki adımlı doğrulama kapatılsın mı?"
          text="Kapatırsan girişte sadece e-posta ve şifre yeterli olur."
          ok="Kapat"
          danger
          onClose={() => setOpen(null)}
          onOk={() => {
            disableSecondStep()
              .then(() => {
                refresh()
                toast('İki adımlı doğrulama kapatıldı')
              })
              .catch((e) => toast(trError(e instanceof Error ? e.message : String(e))))
          }}
        />
      )}
    </>
  )
}

function EnrollSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [en, setEn] = useState<Enrollment | null>(null)
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    startEnroll()
      .then(setEn)
      .catch((e) => setErr(trError(e instanceof Error ? e.message : String(e))))
  }, [])

  const verify = async () => {
    if (!en) return
    setBusy(true)
    setErr(null)
    try {
      await finishEnroll(en.factorId, code)
      onDone()
    } catch (e) {
      setErr(trError(e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: '4px 4px 6px' }}>İki adımlı doğrulamayı aç</h3>
      {!en && !err && <p className="small-note">Hazırlanıyor…</p>}
      {en && (
        <>
          <p className="small-note" style={{ marginTop: 0 }}>
            <b>1.</b> Aşağıdaki düğmeye dokun, iPhone "Doğrulama kodunu Şifreler'e ekle" diye soracak. Bu uygulamanın giriş kaydını seç ya da yeni kayıt oluştur.
          </p>
          <a className="btn primary block" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }} href={en.uri}>
            Şifreler uygulamasına ekle
          </a>
          <p className="small-note">
            Düğme işe yaramazsa: Ayarlar → Şifreler → bu site → "Doğrulama Kodu Ayarla" → "Kurulum anahtarını gir" ve şu anahtarı yapıştır:
          </p>
          <button
            className="chip"
            style={{ width: '100%', justifyContent: 'space-between', fontFamily: 'monospace', fontSize: 13, wordBreak: 'break-all', textAlign: 'left' }}
            onClick={() => {
              void navigator.clipboard?.writeText(en.secret).then(() => setCopied(true))
            }}
          >
            <span>{en.secret}</span>
            <span style={{ flex: 'none', display: 'flex', gap: 4, alignItems: 'center' }}>
              <Copy size={14} /> {copied ? 'Kopyalandı' : 'Kopyala'}
            </span>
          </button>
          <details style={{ margin: '10px 4px', color: 'var(--muted)', fontSize: 13 }}>
            <summary>Başka cihazdan kurmak için karekod</summary>
            <img src={en.qr} alt="Karekod" style={{ width: 180, height: 180, background: '#fff', borderRadius: 12, marginTop: 8 }} />
          </details>
          <p className="small-note">
            <b>2.</b> Şifreler uygulamasında görünen 6 haneli kodu buraya yaz:
          </p>
          <input
            className="field"
            style={{ fontSize: 24, letterSpacing: 8, textAlign: 'center' }}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="••••••"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
        </>
      )}
      {err && <div className="err">{err}</div>}
      <div className="btn-row">
        <button className="btn outline" onClick={onClose}>
          Vazgeç
        </button>
        <button className="btn primary" disabled={!en || code.length !== 6 || busy} onClick={() => void verify()}>
          {busy ? '…' : 'Doğrula ve aç'}
        </button>
      </div>
    </Sheet>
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
