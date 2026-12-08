// "İşlem raporu": eski uygulamadaki gibi düzenli tablo. PDF ve Excel (.xlsx) olarak çıkar.
import { occurrencesBetween, type Currency, type DB, type Kind } from '../shared/core'
import { fmtDate } from './format'

export interface ReportRow {
  date: string
  name: string
  kind: Kind
  category: string
  amount: number
  paid: number
  currency: Currency
  status: string
}

export interface Report {
  from: string
  to: string
  title: string
  rows: ReportRow[]
  income: number
  expense: number
  /** Toplamda kullanılan kurlar (sadece raporda geçen dövizler). */
  rates: { currency: Currency; rate: number }[]
}

const STATUS = { paid: 'Ödendi', partial: 'Kısmi ödendi', unpaid: 'Ödenmedi', card: 'Kredi kartından' } as const

export function buildReport(db: DB, from: string, to: string, kind: 'all' | Kind, rate: (c: Currency) => number): Report {
  const cats = new Map(db.categories.map((c) => [c.id, c.name]))
  const occ = occurrencesBetween(db, from, to).filter((o) => kind === 'all' || o.kind === kind)
  const rows = occ.map((o) => ({
    date: o.date,
    name: o.name,
    kind: o.kind,
    category: cats.get(o.category_id ?? '') ?? '',
    amount: o.amount,
    paid: o.paid,
    currency: o.currency,
    status: STATUS[o.status],
  }))
  // Toplamlar eski rapordaki gibi kalemlerin tutarından; kredi kartından çekilenler zaten kart ekstresinde sayıldığı için hariç.
  const sum = (k: Kind) => occ.filter((o) => o.kind === k && o.status !== 'card').reduce((a, o) => a + o.amount * rate(o.currency), 0)
  const used = [...new Set(occ.map((o) => o.currency))].filter((c) => c !== 'TRY')
  return {
    from,
    to,
    title: kind === 'expense' ? 'Tüm Giderler' : kind === 'income' ? 'Tüm Gelirler' : 'Gelir ve Giderler',
    rows,
    income: sum('income'),
    expense: sum('expense'),
    rates: used.map((c) => ({ currency: c, rate: rate(c) })),
  }
}

const n2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const n4 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const signed = (n: number, sign: '+' | '-') => `${sign}${n2.format(Math.abs(n))}`
const rangeText = (r: Report) => `Tarih aralığı: ${fmtDate(r.from)} - ${fmtDate(r.to)}`
const ratesText = (r: Report) => (r.rates.length ? 'Kullanılan kurlar: ' + r.rates.map((x) => `1 ${x.currency} = ${n4.format(x.rate)} TRY`).join(' · ') : '')
export const fileName = (r: Report, ext: string) => `Gelir Gider - ${r.title} (${fmtDate(r.from)} - ${fmtDate(r.to)}).${ext}`

// ---------- PDF ----------

type PdfLibs = { jsPDF: typeof import('jspdf').jsPDF; autoTable: typeof import('jspdf-autotable').default; fonts: [string, string] }
let pdfLibs: Promise<PdfLibs> | null = null

const toBase64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Kütüphaneleri ve Türkçe karakterli yazı tipini önceden yükler (paylaş düğmesi gecikmesin diye). */
export function preloadPdf(): Promise<PdfLibs> {
  pdfLibs ??= (async () => {
    const font = (f: string) => fetch(import.meta.env.BASE_URL + 'fonts/' + f).then((r) => r.arrayBuffer()).then(toBase64)
    const [{ jsPDF }, { default: autoTable }, regular, bold] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
      font('Roboto-Regular.ttf'),
      font('Roboto-Bold.ttf'),
    ])
    return { jsPDF, autoTable, fonts: [regular, bold] as [string, string] }
  })()
  pdfLibs.catch(() => (pdfLibs = null))
  return pdfLibs
}

export function makePdf(r: Report, libs: PdfLibs): Blob {
  const { jsPDF, autoTable, fonts } = libs
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.addFileToVFS('Roboto-Regular.ttf', fonts[0])
  doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal')
  doc.addFileToVFS('Roboto-Bold.ttf', fonts[1])
  doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold')
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 40

  // Başlık
  doc.setFont('Roboto', 'bold').setFontSize(22).setTextColor(17, 24, 39)
  doc.text('İşlem raporu', M, 62)
  doc.setFont('Roboto', 'normal').setFontSize(10.5).setTextColor(107, 114, 128)
  doc.text(rangeText(r), M, 82)
  doc.setDrawColor(209, 213, 219).setLineWidth(0.6).line(M, 94, M + 240, 94)

  // Toplamlar kutusu
  const boxY = 106
  const boxH = r.rates.length ? 118 : 104
  doc.setFillColor(243, 244, 246).roundedRect(M, boxY, W - 2 * M, boxH, 8, 8, 'F')
  doc.setFont('Roboto', 'bold').setFontSize(12).setTextColor(17, 24, 39)
  doc.text('Toplamlar', M + 14, boxY + 22)
  const left = r.income - r.expense
  const lines: [string, string, [number, number, number]][] = [
    ['TRY · Gelir', signed(r.income, '+'), r.income > 0 ? [22, 128, 61] : [55, 65, 81]],
    ['TRY · Gider', signed(r.expense, '-'), r.expense > 0 ? [220, 38, 38] : [55, 65, 81]],
    ['TRY · Kalan', signed(left, left < 0 ? '-' : '+'), left < 0 ? [220, 38, 38] : left > 0 ? [22, 128, 61] : [55, 65, 81]],
  ]
  doc.setFont('Roboto', 'normal').setFontSize(11)
  lines.forEach(([label, value, color], i) => {
    const y = boxY + 44 + i * 19
    doc.setTextColor(31, 41, 55).text(label, M + 14, y)
    doc.setTextColor(...color).text(value, W - M - 14, y, { align: 'right' })
  })
  if (r.rates.length) {
    doc.setFontSize(8.5).setTextColor(107, 114, 128).text(ratesText(r), M + 14, boxY + boxH - 12)
  }

  // Tablo
  autoTable(doc, {
    startY: boxY + boxH + 18,
    margin: { left: M, right: M, bottom: 50 },
    head: [['Tarih', 'Başlık', 'Tür', 'Kategori', 'Tutar', 'Ödenen tutar', 'Para birimi', 'Durum']],
    body: r.rows.map((x) => [
      fmtDate(x.date),
      x.name,
      x.kind === 'expense' ? 'Gider' : 'Gelir',
      x.category,
      n2.format(x.amount),
      n2.format(x.paid),
      x.currency,
      x.status,
    ]),
    styles: { font: 'Roboto', fontSize: 8.5, textColor: [17, 24, 39], cellPadding: { top: 5, bottom: 5, left: 4, right: 4 }, lineColor: [229, 231, 235], lineWidth: 0.5, valign: 'middle' },
    headStyles: { font: 'Roboto', fontStyle: 'bold', fillColor: [243, 244, 246], textColor: [17, 24, 39], halign: 'center' },
    bodyStyles: { fillColor: [255, 255, 255] },
    columnStyles: {
      0: { cellWidth: 66 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 44 },
      3: { cellWidth: 72 },
      4: { cellWidth: 60, halign: 'right' },
      5: { cellWidth: 60, halign: 'right' },
      6: { cellWidth: 40 },
      7: { cellWidth: 54 },
    },
    theme: 'grid',
  })

  // Alt bilgi ve sayfa numaraları
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFont('Roboto', 'bold').setFontSize(9).setTextColor(75, 85, 99).text('Gelir Gider ile oluşturuldu', M, H - 26)
    doc.setFont('Roboto', 'normal').setTextColor(107, 114, 128).text(`Sayfa ${p} / ${pages}`, W - M, H - 26, { align: 'right' })
  }
  return doc.output('blob')
}

// ---------- Excel (.xlsx) ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const col = (i: number) => String.fromCharCode(65 + i)
const serial = (d: string) => (Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000

// Hücre biçimleri (styles.xml'deki cellXfs sırası)
const S = { head: 1, date: 2, text: 3, num: 4, title: 5, muted: 6, label: 7, plus: 8, minus: 9 }

export async function makeXlsx(r: Report): Promise<Blob> {
  const { zipSync, strToU8 } = await import('fflate')
  type Cell = { v: string | number; s: number; date?: boolean }
  const rows: (Cell | null)[][] = []
  const t = (v: string, s = S.text): Cell => ({ v, s })
  const left = r.income - r.expense
  rows.push([t('İşlem raporu', S.title)])
  rows.push([t(rangeText(r), S.muted)])
  rows.push([])
  rows.push([t('Toplamlar', S.label)])
  rows.push([t('TRY · Gelir', 0), null, null, null, { v: Math.round(r.income * 100) / 100, s: S.plus }])
  rows.push([t('TRY · Gider', 0), null, null, null, { v: -Math.round(r.expense * 100) / 100, s: S.minus }])
  rows.push([t('TRY · Kalan', 0), null, null, null, { v: Math.round(left * 100) / 100, s: left < 0 ? S.minus : S.plus }])
  if (r.rates.length) rows.push([t(ratesText(r), S.muted)])
  rows.push([])
  const headRow = rows.length + 1
  rows.push(['Tarih', 'Başlık', 'Tür', 'Kategori', 'Tutar', 'Ödenen tutar', 'Para birimi', 'Durum'].map((h) => t(h, S.head)))
  for (const x of r.rows) {
    rows.push([
      { v: serial(x.date), s: S.date },
      t(x.name),
      t(x.kind === 'expense' ? 'Gider' : 'Gelir'),
      t(x.category),
      { v: x.amount, s: S.num },
      { v: x.paid, s: S.num },
      t(x.currency),
      t(x.status),
    ])
  }
  const lastRow = rows.length
  const sheetRows = rows
    .map((cells, ri) => {
      const rn = ri + 1
      const cs = cells
        .map((c, ci) => {
          if (!c) return ''
          const ref = `${col(ci)}${rn}`
          return typeof c.v === 'number'
            ? `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`
            : `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`
        })
        .join('')
      return `<row r="${rn}"${ri === 0 ? ' ht="28" customHeight="1"' : ''}>${cs}</row>`
    })
    .join('')
  const widths = [13, 30, 8, 14, 13, 14, 11, 16]
  const sheet =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${sheetRows}</sheetData>` +
    `<autoFilter ref="A${headRow}:H${lastRow}"/>` +
    `</worksheet>`
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="3"><numFmt numFmtId="164" formatCode="d mmm yyyy"/><numFmt numFmtId="165" formatCode="+#,##0.00;-#,##0.00;0.00"/><numFmt numFmtId="166" formatCode="#,##0.00"/></numFmts>` +
    `<fonts count="6">` +
    `<font><sz val="11"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="18"/><name val="Calibri"/></font>` +
    `<font><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>` +
    `<font><sz val="11"/><color rgb="FF16803D"/><name val="Calibri"/></font>` +
    `<font><sz val="11"/><color rgb="FFDC2626"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFE5E7EB"/></left><right style="thin"><color rgb="FFE5E7EB"/></right><top style="thin"><color rgb="FFE5E7EB"/></top><bottom style="thin"><color rgb="FFE5E7EB"/></bottom><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="10">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` + // 0 düz
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>` + // 1 başlık
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>` + // 2 tarih
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>` + // 3 metin
    `<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>` + // 4 sayı
    `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` + // 5 rapor başlığı
    `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>` + // 6 gri yazı
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` + // 7 kalın
    `<xf numFmtId="165" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>` + // 8 artı (yeşil)
    `<xf numFmtId="165" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>` + // 9 eksi (kırmızı)
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  const files = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="Rapor" sheetId="1" r:id="rId1"/></sheets>` +
        `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Rapor!$A$${headRow}:$H$${lastRow}</definedName></definedNames></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
    'xl/styles.xml': strToU8(styles),
  }
  return new Blob([zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

// ---------- Telefona verme ----------

/** iPhone'da paylaş menüsünü açar ("Dosyalar'a Kaydet", WhatsApp…); bilgisayarda dosyayı indirir. */
export async function deliver(blob: Blob, name: string): Promise<void> {
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  if (mobile && navigator.canShare) {
    const file = new File([blob], name, { type: blob.type })
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        // paylaşım açılamadıysa indirmeye düş
      }
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
