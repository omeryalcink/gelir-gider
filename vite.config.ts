import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages'te uygulama /<repo-adı>/ altında yayınlanır; BASE_PATH ile ayarlanır.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
})
