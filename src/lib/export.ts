import { loadPart } from './lazy'

export type Row = Record<string, string | number | null | undefined>

export async function exportExcel(filename: string, sheets: { name: string; rows: Row[] }[]) {
  const XLSX = await loadPart(() => import('xlsx-js-style'))
  if (!XLSX) return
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
