# Gelir Gider

iPhone'a ana ekrandan kurulan (PWA) kişisel gelir, gider ve birikim takip uygulaması.

- **Arayüz:** React + TypeScript + Vite (`src/`)
- **Bulut:** Supabase: veritabanı, giriş, bildirim sunucusu (`supabase/`)
- **Yayın:** GitHub Pages (`.github/workflows/deploy.yml`)

## Komutlar

```
npm run dev     # bilgisayarda çalıştır (http://localhost:5173)
npm test        # tekrar/düzenleme mantığı testleri
npm run build   # yayın derlemesi
```

`.env.production` dosyasında Supabase adresi ve herkese açık anahtarlar bulunur (bunlar gizli değildir; veriler satır düzeyinde güvenlikle korunur).
Supabase yoksa uygulama "yerel mod"da çalışır ve veriler yalnızca o cihazda tutulur.

## Yapı

| Dosya | Görev |
|---|---|
| `src/shared/core.ts` | Tipler, tarih ve tekrar hesabı (bildirim sunucusuyla ortak) |
| `src/lib/ops.ts` | Ekleme, ödeme, "sadece bu / bu ve sonrakiler / tümü" düzenleme ve silme |
| `src/lib/backend.ts` | Supabase ya da yerel depolama |
| `src/lib/fx.ts` | Döviz ve gram altın kurları |
| `supabase/functions/send-reminders` | 15 dakikada bir çalışan bildirim gönderici |
