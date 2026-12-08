// Uygulama simgelerini üretir (bağımlılıksız PNG yazıcı). Çalıştır: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}
function png(size, px) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// Şekiller 0..1 koordinatlarında: yuvarlatılmış dikdörtgen içinde mi?
const inRRect = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}
const bars = [
  [0.22, 0.56, 0.36, 0.78],
  [0.43, 0.42, 0.57, 0.78],
  [0.64, 0.26, 0.78, 0.78],
]
function render(size) {
  const ss = 4
  const px = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size
          const v = (y + (sy + 0.5) / ss) / size
          // Arka plan: koyu maviden maviye çapraz geçiş
          const t = (u + v) / 2
          let c = [0x0f + (0x25 - 0x0f) * t, 0x34 + (0x63 - 0x34) * t, 0x8a + (0xeb - 0x8a) * t]
          if (bars.some(([a, bb, cc, d]) => inRRect(u, v, a, bb, cc, d, 0.035))) c = [255, 255, 255]
          else if (inRRect(u, v, 0.18, 0.81, 0.82, 0.84, 0.015)) c = [200, 215, 255]
          r += c[0]
          g += c[1]
          b += c[2]
        }
      const i = (y * size + x) * 4
      px[i] = r / ss / ss
      px[i + 1] = g / ss / ss
      px[i + 2] = b / ss / ss
      px[i + 3] = 255
    }
  return png(size, px)
}
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  writeFileSync(new URL('../public/' + name, import.meta.url), render(size))
  console.log('yazıldı', name)
}
