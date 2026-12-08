import type { Session } from '@supabase/supabase-js'
import { ChartColumn, PiggyBank, ReceiptText, Settings as Cog, Wallet } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { needsSecondStep } from './lib/auth'
import { refreshSubscription } from './lib/push'
import { supabase } from './lib/supabase'
import { Analysis } from './screens/Analysis'
import { Auth } from './screens/Auth'
import { Ledger } from './screens/Ledger'
import { Savings } from './screens/Savings'
import { SettingsScreen } from './screens/Settings'
import { StoreProvider, useStore } from './store'
import { Toast } from './ui'

type Tab = 'expense' | 'income' | 'savings' | 'analysis' | 'settings'

const TABS: { key: Tab; label: string; icon: ReactNode }[] = [
  { key: 'expense', label: 'Gider', icon: <ReceiptText /> },
  { key: 'income', label: 'Gelir', icon: <Wallet /> },
  { key: 'savings', label: 'Birikim', icon: <PiggyBank /> },
  { key: 'analysis', label: 'Analiz', icon: <ChartColumn /> },
  { key: 'settings', label: 'Ayarlar', icon: <Cog /> },
]

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  const [needCode, setNeedCode] = useState<boolean | null>(null)
  const [recovery, setRecovery] = useState(false)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(s)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  // İki adımlı doğrulama açıksa, kod girilmeden uygulama açılmaz.
  const recheck = () => {
    if (!supabase || !session) return setNeedCode(null)
    void needsSecondStep().then(setNeedCode)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(recheck, [session?.access_token])

  if (supabase && session === undefined) return null
  if (supabase && !session) return <Auth />
  if (supabase && needCode === null) return null
  if (needCode) return <Auth stage="code" onDone={recheck} />
  if (recovery) return <Auth stage="recovery" onDone={() => setRecovery(false)} />
  return (
    <StoreProvider key={session?.user.id ?? 'local'}>
      <Shell />
    </StoreProvider>
  )
}

function Shell() {
  const { db, status, error, reload } = useStore()
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('gg-tab') as Tab) || 'expense')

  useEffect(() => {
    sessionStorage.setItem('gg-tab', tab)
    window.scrollTo(0, 0)
  }, [tab])

  // Tema
  useEffect(() => {
    const apply = () => {
      const t = db.settings.theme
      const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111318' : '#f6f7fb')
    }
    apply()
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [db.settings.theme])

  useEffect(() => {
    void refreshSubscription()
  }, [])

  if (status === 'loading') return <div className="empty" style={{ paddingTop: 120 }}>Yükleniyor…</div>
  if (status === 'error')
    return (
      <div className="empty" style={{ paddingTop: 120 }}>
        Veriler yüklenemedi.
        <br />
        <small>{error}</small>
        <br />
        <br />
        <button className="btn primary" style={{ padding: '0 24px', flex: 'none' }} onClick={reload}>
          Tekrar dene
        </button>
      </div>
    )

  return (
    <div className="app">
      {tab === 'expense' && <Ledger key="e" kind="expense" />}
      {tab === 'income' && <Ledger key="i" kind="income" />}
      {tab === 'savings' && <Savings />}
      {tab === 'analysis' && <Analysis />}
      {tab === 'settings' && <SettingsScreen />}
      <nav className="nav">
        <div className="nav-inner">
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
              <span className="pill">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      <Toast />
    </div>
  )
}
