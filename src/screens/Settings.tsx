import { Bell, ChevronRight, Database, Download, LogOut, Palette, Tags, Upload, User, FileSpreadsheet, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { deleteCategory, uid, upsertRow } from '../lib/ops'
import { fmtDate } from '../lib/format'
import { disablePush, enablePush, getPushState, isIOS, testNotification, type PushState } from '../lib/push'
import { supabase } from '../lib/supabase'
import { occurrencesBetween, type Category, type DB, type Kind } from '../shared/core'
import { clearLocalCopies, useStore } from '../store'
import { Confirm, Page, Radio, Sheet, Switch } from '../ui'
import { SecuritySection } from './Security'

export function SettingsScreen() {
  const { db, setSettings, toast } = useStore()
  const s = db.settings
  const [page, setPage] = useState<'cats' | null>(null)
  const [push, setPush] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [restore, setRestore] = useState<DB | null>(null)
  const [csvOpen, setCsvOpen] = useState(false)

  useEffect(() => {
    void getPushState().then(setPush)
    void supabase?.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null))
  }, [])

  const togglePush = async () => {
    setBusy(true)
    try {
      if (push === 'on') {
        await disablePush()
        setPush('off')
      } else {
        const r = await enablePush()
        setPush(r)
        if (r === 'on') toast('Bildirimler bu cihazda açıldı')
      }
    } catch (e) {
      console.error(e)
      toast('Bildirim açılamadı: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  const pushText: Record<PushState, string> = {
    on: 'Bu cihaza bildirim gelecek',
    off: 'Bu cihazda kapalı. Açmak için dokun.',
    denied: 'İzin reddedilmiş. iPhone Ayarlar → Bildirimler → Gelir Gider’den aç.',
    'not-installed': 'Önce Safari’de Paylaş → “Ana Ekrana Ekle” yap, uygulamayı oradan aç.',
    unsupported: 'Bu tarayıcı bildirim desteklemiyor.',
    'no-server': 'Bildirim sunucusu henüz bağlanmadı.',
  }

  const download = () => {
    const blob = new Blob([JSON.stringify({ app: 'gelir-gider', version: 1, exported_at: new Date().toISOString(), ...db }, null, 2)], {
      type: 'application/json',
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `gelir-gider-yedek-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }

  const pickFile = () => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = 'application/json,.json'
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return
      try {
        const j = JSON.parse(await f.text())
        if (!Array.isArray(j.series) || !Array.isArray(j.categories)) throw new Error('Geçersiz yedek')
        setRestore(j)
      } catch {
        toast('Bu dosya bir yedek değil')
      }
    }
    inp.click()
  }

  return (
    <div className="screen">
      <div className="head">
      <div className="topbar">
        <h1>Ayarlar</h1>
      </div>
      </div>

      <div className="group-title">Bildirimler</div>
      <div className="list">
        <button className="item" onClick={togglePush} disabled={busy || push === 'not-installed' || push === 'no-server'}>
          <span className="ic">
            <Bell />
          </span>
          <span className="t">
            Bu cihazda bildirimler
            <small>{push ? pushText[push] : '…'}</small>
          </span>
          {(push === 'on' || push === 'off') && <Switch on={push === 'on'} onChange={() => void togglePush()} />}
        </button>
        <label className="item">
          <span className="t">
            Bildirim saati<small>Ödeme günü bu saatte hatırlatılır</small>
          </span>
          <input type="time" value={s.notify_time} onChange={(e) => e.target.value && setSettings({ notify_time: e.target.value })} />
        </label>
        <label className="item">
          <span className="t">Ne zaman?</span>
          <select value={s.days_before} onChange={(e) => setSettings({ days_before: Number(e.target.value) })}>
            <option value={0}>Sadece gününde</option>
            <option value={1}>1 gün önce</option>
            <option value={2}>2 gün önce</option>
            <option value={3}>3 gün önce</option>
          </select>
        </label>
        <div className="item">
          <span className="t">
            Ödenene kadar tekrarla<small>Aynı gün içinde, işaretleyene kadar</small>
          </span>
          <Switch on={s.repeat_enabled} onChange={(v) => setSettings({ repeat_enabled: v })} />
        </div>
        {s.repeat_enabled && (
          <>
            <label className="item">
              <span className="t">Tekrar aralığı</span>
              <select value={s.repeat_hours} onChange={(e) => setSettings({ repeat_hours: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((h) => (
                  <option key={h} value={h}>
                    {h} saatte bir
                  </option>
                ))}
              </select>
            </label>
            <label className="item">
              <span className="t">En geç saat</span>
              <input type="time" value={s.repeat_until} onChange={(e) => e.target.value && setSettings({ repeat_until: e.target.value })} />
            </label>
          </>
        )}
        <div className="item">
          <span className="t">
            Gecikenleri her gün hatırlat<small>Ödenmeyen kalemler için ertesi günler de bildirim gelir</small>
          </span>
          <Switch on={s.overdue_daily} onChange={(v) => setSettings({ overdue_daily: v })} />
        </div>
        {push === 'on' && (
          <button className="item" onClick={() => void testNotification()}>
            <span className="t" style={{ color: 'var(--primary-2)' }}>
              Deneme bildirimi gönder
            </span>
          </button>
        )}
      </div>

      <div className="group-title">Genel</div>
      <div className="list">
        <button className="item" onClick={() => setPage('cats')}>
          <span className="ic">
            <Tags />
          </span>
          <span className="t">Kategoriler</span>
          <ChevronRight className="chevron" />
        </button>
        <label className="item">
          <span className="ic">
            <Palette />
          </span>
          <span className="t">Tema</span>
          <select value={s.theme} onChange={(e) => setSettings({ theme: e.target.value as DB['settings']['theme'] })}>
            <option value="system">Sistem</option>
            <option value="dark">Koyu</option>
            <option value="light">Açık</option>
          </select>
        </label>
      </div>

      <div className="group-title">Veri</div>
      <div className="list">
        <button className="item" onClick={download}>
          <span className="ic">
            <Download />
          </span>
          <span className="t">
            Yedeği indir<small>Tüm kayıtların tek dosyada (JSON)</small>
          </span>
        </button>
        <button className="item" onClick={pickFile}>
          <span className="ic">
            <Upload />
          </span>
          <span className="t">
            Yedekten geri yükle<small>Mevcut kayıtların yerine yedektekiler gelir</small>
          </span>
        </button>
        <button className="item" onClick={() => setCsvOpen(true)}>
          <span className="ic">
            <FileSpreadsheet />
          </span>
          <span className="t">
            Excel'e aktar (CSV)<small>Seçtiğin tarih aralığındaki tüm kayıtlar</small>
          </span>
        </button>
      </div>

      {supabase && <SecuritySection />}

      <div className="group-title">Hesap</div>
      <div className="list">
        <div className="item">
          <span className="ic">
            {supabase ? <User /> : <Database />}
          </span>
          <span className="t">
            {supabase ? (email ?? '…') : 'Yerel mod'}
            <small>{supabase ? 'Veriler bulutta saklanıyor. Yeni telefonda bu hesapla giriş yapman yeterli.' : 'Veriler sadece bu cihazda.'}</small>
          </span>
        </div>
        {supabase && (
          <button className="item" onClick={() => {
              clearLocalCopies()
              void supabase!.auth.signOut().then(() => location.reload())
            }}>
            <span className="ic" style={{ background: 'var(--red)' }}>
              <LogOut />
            </span>
            <span className="t">Çıkış yap</span>
          </button>
        )}
      </div>
      {isIOS() && <p className="small-note">İpucu: Uygulamayı Safari'de açıp Paylaş → "Ana Ekrana Ekle" ile kurduysan tam ekran çalışır ve bildirim alabilir.</p>}

      {page === 'cats' && <CategoryManager onClose={() => setPage(null)} />}
      {csvOpen && <CsvExport onClose={() => setCsvOpen(false)} />}
      {restore && <RestoreConfirm data={restore} onClose={() => setRestore(null)} />}
    </div>
  )
}

function RestoreConfirm({ data, onClose }: { data: DB; onClose: () => void }) {
  const { replaceAll, toast } = useStore()
  return (
    <Confirm
      title="Yedek geri yüklensin mi?"
      text={`${data.series.length} kayıt, ${data.payments.length} ödeme yüklenecek. Şu anki tüm kayıtların silinip yedektekiler yazılacak.`}
      ok="Geri yükle"
      danger
      onClose={onClose}
      onOk={() => {
        replaceAll(data)
          .then(() => toast('Yedek geri yüklendi'))
          .catch((e) => toast('Geri yükleme başarısız: ' + (e instanceof Error ? e.message : e)))
      }}
    />
  )
}

function CsvExport({ onClose }: { onClose: () => void }) {
  const { db, today } = useStore()
  const [from, setFrom] = useState(today.slice(0, 4) + '-01-01')
  const [to, setTo] = useState(today.slice(0, 4) + '-12-31')
  const [kind, setKind] = useState<'all' | Kind>('all')
  const run = () => {
    const cats = new Map(db.categories.map((c) => [c.id, c.name]))
    const rows = occurrencesBetween(db, from, to).filter((o) => kind === 'all' || o.kind === kind)
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const dec = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
    const lines = [
      ['Tarih', 'Tür', 'Ad', 'Kategori', 'Tutar', 'Para birimi', 'Durum', 'Ödenen', 'Kalan', 'Kartla'].map(esc).join(';'),
      ...rows.map((o) =>
        [
          fmtDate(o.date),
          o.kind === 'expense' ? 'Gider' : 'Gelir',
          o.name,
          cats.get(o.category_id ?? '') ?? '',
          dec(o.amount),
          o.currency,
          o.status === 'paid' ? 'Ödendi' : o.status === 'partial' ? 'Kısmi' : o.status === 'card' ? 'Kart' : 'Ödenmedi',
          dec(o.paid),
          dec(o.remaining),
          o.series.card_paid ? 'Evet' : 'Hayır',
        ]
          .map(esc)
          .join(';'),
      ),
    ]
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `gelir-gider-${from}_${to}.csv`
    a.click()
    onClose()
  }
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: '4px 4px 14px' }}>Excel'e aktar</h3>
      <div className="list">
        <label className="item">
          <span className="t">Başlangıç</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="item">
          <span className="t">Bitiş</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="item">
          <span className="t">Tür</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as 'all' | Kind)}>
            <option value="all">Gelir ve gider</option>
            <option value="expense">Sadece gider</option>
            <option value="income">Sadece gelir</option>
          </select>
        </label>
      </div>
      <button className="btn primary block" onClick={run}>
        İndir
      </button>
    </Sheet>
  )
}

const COLORS = ['#EC4899', '#EF4444', '#F97316', '#F59E0B', '#EAB308', '#22C55E', '#10B981', '#06B6D4', '#3B82F6', '#6366F1', '#8B5CF6', '#64748B', '#6B7280']

function CategoryManager({ onClose }: { onClose: () => void }) {
  const { db, commit } = useStore()
  const [kind, setKind] = useState<Kind>('expense')
  const [edit, setEdit] = useState<Category | null>(null)
  const [del, setDel] = useState<Category | null>(null)
  const cats = db.categories.filter((c) => c.kind === kind).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'tr'))
  const usage = (id: string) => db.series.filter((s) => s.category_id === id).length

  return (
    <Page
      title="Kategoriler"
      left={
        <button className="link-btn" onClick={onClose}>
          Kapat
        </button>
      }
    >
      <div className="seg">
        <button className={kind === 'expense' ? 'on' : ''} onClick={() => setKind('expense')}>
          Gider
        </button>
        <button className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')}>
          Gelir
        </button>
      </div>
      <div className="list">
        <button className="item" onClick={() => setEdit({ id: '', kind, name: '', color: COLORS[8], sort: 50 })}>
          <span className="ic">
            <Plus />
          </span>
          <span className="t">Kategori ekle</span>
        </button>
        {cats.map((c) => (
          <button className="item" key={c.id} onClick={() => setEdit(c)}>
            <span className="dot" style={{ background: c.color, width: 16, height: 16, margin: '0 10px' }} />
            <span className="t">
              {c.name}
              <small>{usage(c.id)} kayıt</small>
            </span>
            <ChevronRight className="chevron" />
          </button>
        ))}
      </div>

      {edit && (
        <Sheet onClose={() => setEdit(null)}>
          <h3 style={{ margin: '4px 4px 14px' }}>{edit.id ? 'Kategoriyi düzenle' : 'Yeni kategori'}</h3>
          <input className="field" placeholder="Ad" value={edit.name} autoFocus onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <div className="group-title">Renk</div>
          <div className="swatches">
            {COLORS.map((col) => (
              <button key={col} className={edit.color === col ? 'on' : ''} style={{ background: col }} onClick={() => setEdit({ ...edit, color: col })} />
            ))}
          </div>
          <div className="btn-row">
            {edit.id && (
              <button
                className="btn outline"
                style={{ color: 'var(--red)' }}
                onClick={() => {
                  setDel(edit)
                  setEdit(null)
                }}
              >
                Sil
              </button>
            )}
            <button
              className="btn primary"
              disabled={!edit.name.trim()}
              onClick={() => {
                commit(upsertRow('categories', { ...edit, id: edit.id || uid(), name: edit.name.trim() }))
                setEdit(null)
              }}
            >
              Kaydet
            </button>
          </div>
        </Sheet>
      )}
      {del && (
        <DeleteCategory
          cat={del}
          others={db.categories.filter((c) => c.kind === del.kind && c.id !== del.id)}
          onClose={() => setDel(null)}
          onDelete={(fallback) => commit(deleteCategory(db, del.id, fallback))}
        />
      )}
    </Page>
  )
}

function DeleteCategory({
  cat,
  others,
  onClose,
  onDelete,
}: {
  cat: Category
  others: Category[]
  onClose: () => void
  onDelete: (fallback: string | null) => void
}) {
  const [target, setTarget] = useState(others.find((c) => c.name === 'Diğer')?.id ?? others[0]?.id ?? null)
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: '4px 4px 6px' }}>"{cat.name}" silinsin mi?</h3>
      <p className="small-note">Bu kategorideki kayıtlar şuraya taşınsın:</p>
      <div className="list">
        {others.map((c) => (
          <button key={c.id} className="item" onClick={() => setTarget(c.id)}>
            <span className="dot" style={{ background: c.color, width: 14, height: 14 }} />
            <span className="t">{c.name}</span>
            <Radio on={target === c.id} />
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn outline" onClick={onClose}>
          Vazgeç
        </button>
        <button
          className="btn danger"
          onClick={() => {
            onDelete(target)
            onClose()
          }}
        >
          Sil
        </button>
      </div>
    </Sheet>
  )
}
