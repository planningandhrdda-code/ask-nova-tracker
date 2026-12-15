import * as XLSX from 'xlsx-js-style'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

export type Row = Record<string, string | number | null | undefined>

export function exportExcel(filename: string, sheets: { name: string; rows: Row[] }[]) {
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows)
    const cols = Object.keys(s.rows[0] ?? {})
    ws['!cols'] = cols.map((c) => ({ wch: Math.max(c.length, ...s.rows.map((r) => String(r[c] ?? '').length)) + 2 }))
    cols.forEach((_, i) => {
      const cell = ws[XLSX.utils.encode_cell({ r: 0, c: i })]
      if (cell) cell.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '6D28D9' } } }
    })
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31))
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : filename + '.xlsx')
}

export function exportPdf(filename: string, title: string, rows: Row[], subtitle?: string) {
  const doc = new jsPDF({ orientation: 'landscape' })
  doc.setFontSize(16); doc.text(title, 14, 16)
  if (subtitle) { doc.setFontSize(10); doc.setTextColor(100); doc.text(subtitle, 14, 23) }
  const cols = Object.keys(rows[0] ?? {})
  autoTable(doc, {
    startY: subtitle ? 28 : 22,
    head: [cols],
    body: rows.map((r) => cols.map((c) => String(r[c] ?? ''))),
    headStyles: { fillColor: [109, 40, 217] },
    styles: { fontSize: 8 },
  })
  doc.save(filename.endsWith('.pdf') ? filename : filename + '.pdf')
}
