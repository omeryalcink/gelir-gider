import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { backend } from './lib/backend'
import { applyMutation, DEFAULT_CATEGORIES, emptyMutation, uid, type Mutation } from './lib/ops'
import { DEFAULT_SETTINGS, todayIn, type DB, type Settings } from './shared/core'

interface StoreValue {
  db: DB
  status: 'loading' | 'ready' | 'error'
  error: string | null
  today: string
  commit: (m: Mutation) => void
  setSettings: (patch: Partial<Settings>) => void
  replaceAll: (db: DB) => Promise<void>
  reload: () => void
  hidden: boolean
  setHidden: (v: boolean) => void
  toast: (msg: string) => void
  toastMsg: string | null
}

const Ctx = createContext<StoreValue | null>(null)

const EMPTY: DB = { categories: [], series: [], entries: [], payments: [], savings: [], settings: { ...DEFAULT_SETTINGS } }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(EMPTY)
  const dbRef = useRef(db)
  const [status, setStatus] = useState<StoreValue['status']>('loading')
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHiddenState] = useState(() => localStorage.getItem('gg-hidden') === '1')
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [today, setToday] = useState(() => todayIn(DEFAULT_SETTINGS.timezone))
  const toastTimer = useRef<number | undefined>(undefined)
  const queue = useRef<Promise<void>>(Promise.resolve())

  const toast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 3200)
  }, [])

  const set = (next: DB) => {
    dbRef.current = next
    setDb(next)
  }

  const load = useCallback(async () => {
    setStatus((s) => (s === 'ready' ? s : 'loading'))
    try {
      let loaded = await backend.load()
      if (loaded.categories.length === 0) {
        // İlk açılış: varsayılan kategorileri oluştur.
        const m = emptyMutation()
        m.upsert.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }))
        loaded = applyMutation(loaded, m)
        await backend.apply(m, loaded)
      }
      set(loaded)
      setToday(todayIn(loaded.settings.timezone))
      setStatus('ready')
      setError(null)
    } catch (e) {
      console.error(e)
      setError(e instanceof Error ? e.message : String(e))
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    void load()
    // Gün değişince ve uygulamaya geri dönünce tazele.
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setToday(todayIn(dbRef.current.settings.timezone))
        if (backend.mode === 'cloud') void load()
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  const commit = useCallback(
    (m: Mutation) => {
      const next = applyMutation(dbRef.current, m)
      set(next)
      // Kayıtlar sırayla gönderilir ki hızlı art arda işlemler birbirini ezmesin.
      queue.current = queue.current
        .then(() => backend.apply(m, next))
        .catch((e) => {
          console.error(e)
          toast('Kaydedilemedi. İnternet bağlantını kontrol et.')
          void load()
        })
    },
    [load, toast],
  )

  const setSettings = useCallback(
    (patch: Partial<Settings>) => {
      const s = { ...dbRef.current.settings, ...patch }
      const next = { ...dbRef.current, settings: s }
      set(next)
      backend.saveSettings(s, next).catch((e) => {
        console.error(e)
        toast('Ayar kaydedilemedi.')
      })
    },
    [toast],
  )

  /** Yedekten geri yükleme: mevcut her şeyi silip yedeği yazar. */
  const replaceAll = useCallback(
    async (incoming: DB) => {
      const cur = dbRef.current
      const m = emptyMutation()
      m.remove = {
        payments: cur.payments.map((x) => x.id),
        entries: cur.entries.map((x) => x.id),
        savings: cur.savings.map((x) => x.id),
        series: cur.series.map((x) => x.id),
        categories: cur.categories.map((x) => x.id),
      }
      const cleared = applyMutation(cur, m)
      await backend.apply(m, cleared)
      const add = emptyMutation()
      add.upsert = {
        categories: incoming.categories,
        series: incoming.series,
        entries: incoming.entries,
        payments: incoming.payments,
        savings: incoming.savings ?? [],
      }
      const next = { ...applyMutation(cleared, add), settings: { ...DEFAULT_SETTINGS, ...incoming.settings } }
      await backend.apply(add, next)
      await backend.saveSettings(next.settings, next)
      set(next)
    },
    [],
  )

  const setHidden = (v: boolean) => {
    localStorage.setItem('gg-hidden', v ? '1' : '0')
    setHiddenState(v)
  }

  const value = useMemo<StoreValue>(
    () => ({ db, status, error, today, commit, setSettings, replaceAll, reload: load, hidden, setHidden, toast, toastMsg }),
    [db, status, error, today, commit, setSettings, replaceAll, load, hidden, toast, toastMsg],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): StoreValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('StoreProvider yok')
  return v
}
