import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { CHAT_PARTS, SHIFT_COLOR, hourLabel, hourRange, share, type Analysis } from './productivity'
import { coverageLabel } from './coverage'
import { categoryLabel } from './ui'
import { fmtDate, fmtDateTime } from './time'

const W = 210, H = 297, M = 14, CW = W - 2 * M
const INK = '#0f172a', MUTED = '#64748b', GRID = '#e2e8f0', SOFT = '#f8fafc', BRAND = '#6d28d9'

/** The Productivity page as a full written analysis (A4). */
export function exportProductivityPdf(a: Analysis) {
  buildProductivityPdf(a).save(`productivity-analysis-${a.from}-to-${a.to}.pdf`)
}

export function buildProductivityPdf(a: Analysis) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = 0
  const period = a.from === a.to ? fmtDate(a.from) : `${fmtDate(a.from)} – ${fmtDate(a.to)}`
  const num = (n: number) => n.toLocaleString('en-US')
  const text = (s: string, x: number, ty: number, o: { size?: number; bold?: boolean; color?: string; align?: 'left' | 'center' | 'right'; max?: number } = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size ?? 9); doc.setTextColor(o.color ?? INK)
    let t = s
    if (o.max) while (t.length > 3 && doc.getTextWidth(t) > o.max) t = t.slice(0, t.endsWith('...') ? -4 : -1) + '...'
    doc.text(t, x, ty, { align: o.align ?? 'left' })
  }
  const box = (x: number, by: number, w: number, h: number, color: string, r = 0) => { if (w <= 0 || h <= 0) return; doc.setFillColor(color); if (r) doc.roundedRect(x, by, w, h, Math.min(r, w / 2, h / 2), Math.min(r, w / 2, h / 2), 'F'); else doc.rect(x, by, w, h, 'F') }
  const newPage = () => { doc.addPage(); y = 20 }
  const need = (h: number) => { if (y + h > H - 18) newPage() }
  const section = (title: string, intro: string, h: number) => {
    need(h + 18)
    box(M, y - 4.2, 1.6, 6, BRAND); text(title, M + 4, y + 0.6, { size: 14, bold: true }); y += 6
    text(intro, M + 4, y, { size: 9, color: MUTED }); y += 7
  }
  const sub = (title: string, x = M) => text(title, x, y, { size: 10, bold: true })
  const points = (items: { title: string; text: string }[]) => {
    for (const p of items) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5)
      const lines: string[] = doc.splitTextToSize(p.text, CW - 44)
      const h = Math.max(1, lines.length) * 4.6 + 3
      need(h)
      doc.setFont('helvetica', 'bold'); doc.setTextColor(BRAND)
      const tl: string[] = doc.splitTextToSize(p.title, 36)
      doc.text(tl, M, y)
      doc.setFont('helvetica', 'normal'); doc.setTextColor(INK); doc.text(lines, M + 42, y)
      y += Math.max(h, tl.length * 4.6 + 3)
    }
  }

  // ---- cover band
  box(0, 0, W, 46, BRAND); box(0, 46, W, 1.6, '#c026d3')
  text('Ask Nova · Academic support chat', M, 14, { size: 10, color: '#ede9fe' })
  text('Productivity analysis', M, 26, { size: 24, bold: true, color: '#ffffff' })
  text(period, M, 36, { size: 12, color: '#ffffff' })
  text(`Prepared ${fmtDateTime(new Date().toISOString())} (Cairo)`, W - M, 36, { size: 9, color: '#ede9fe', align: 'right' })
  y = 56

  const kpi: [string, string, string][] = [
    ['Resolved chats', num(a.total), `${a.reports.length} shifts`],
    ['Average per day', String(a.dayAvg), a.change ? `${a.change.pct > 0 ? '+' : ''}${a.change.pct}% from ${a.change.avg} before` : `over ${a.days.length} day${a.days.length > 1 ? 's' : ''}`],
    ['Average per shift', String(a.perShift), `${a.active} assistants worked`],
    ['Review quality', a.quality ? `${a.quality} / 5` : '-', `${num(a.reviewed)} chats reviewed`],
  ]
  const kw = (CW - 9) / 4
  kpi.forEach(([l, v, h], i) => { const x = M + i * (kw + 3); box(x, y, kw, 25, SOFT, 2.5); box(x, y, kw, 1.2, ['#7c3aed', '#0891b2', '#059669', '#d97706'][i]); text(l, x + 4, y + 7, { color: MUTED }); text(v, x + 4, y + 15.5, { size: 17, bold: true }); text(h, x + 4, y + 21, { size: 8, color: MUTED, max: kw - 6 }) })
  y += 37

  section('Key findings', 'The period in a few lines.', 20)
  points(a.findings)
  y += 4

  // ---- chat types
  section('Chat types', "The type comes from the supervisor's review, so chats not reviewed yet have no type.", a.pastNote ? 52 : 42)
  let x = M
  for (const t of CHAT_PARTS) { const w = a.mixTotal ? (a.mix[t.key] / a.mixTotal) * CW : 0; box(x, y, Math.max(0, w - 0.5), 9, t.color); x += w }
  y += 14
  CHAT_PARTS.forEach((t, i) => { const bx = M + i * (kw + 3); box(bx, y, kw, 20, SOFT, 2); box(bx + 4, y + 4.2, 3, 3, t.color); text(t.label, bx + 9, y + 7, { size: 8.5, color: MUTED }); text(num(a.mix[t.key]), bx + 4, y + 15.5, { size: 15, bold: true }); text(`${share(a.mix[t.key], a.mixTotal)}%`, bx + kw - 4, y + 15.5, { size: 10, bold: true, color: MUTED, align: 'right' }) })
  y += 24
  if (a.pastNote) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(MUTED)
    const l: string[] = doc.splitTextToSize(a.pastNote, CW); doc.text(l, M, y + 2); y += l.length * 3.8 + 2
  }
  y += 8

  // ---- days and hours
  /** Column chart with a light grid; the highlighted column carries its number. */
  const columns = (cx: number, cw: number, h: number, cols: { label: string; parts: [number, string][]; tag?: string }[], every = 1) => {
    const max = Math.max(1, ...cols.map((c) => c.parts.reduce((t, p) => t + p[0], 0)))
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((s) => max / s <= 4.5) ?? 5000
    const top = Math.max(max * 1.08, step), base = y + h
    doc.setLineWidth(0.2)
    for (let g = 0; g <= top; g += step) { const gy = base - (g / top) * h; doc.setDrawColor(GRID); doc.line(cx + 8, gy, cx + cw, gy); text(String(g), cx + 6, gy + 1, { size: 7, color: MUTED, align: 'right' }) }
    const slot = (cw - 8) / cols.length, bw = Math.min(slot * 0.72, 14)
    cols.forEach((c, i) => {
      const bx = cx + 8 + i * slot + (slot - bw) / 2; let by = base
      for (const [v, color] of c.parts) { const bh = (v / top) * h; by -= bh; box(bx, by, bw, Math.max(0, bh - 0.3), color) }
      if (c.tag) text(c.tag, bx + bw / 2, by - 1.4, { size: 8, bold: true, align: 'center' })
      if (i % every === 0) text(c.label, bx + bw / 2, base + 4, { size: 7, color: MUTED, align: 'center' })
    })
    y = base + 9
  }
  const intro = 'Counted when the assistant marks the chat resolved, Cairo time. A day includes the night shift until 3 AM.'
  if (a.days.length > 1) {
    section('Busiest days', intro, 60)
    sub('Average chats by day of the week'); y += 7
    columns(M, CW, 34, a.weekdays.map((w) => ({ label: w.name, parts: [[w.avg, w === a.topWeekday ? '#c2410c' : '#fdba74']], tag: w.days ? String(w.avg) : 'no data' })))
    y += 3; need(60)
    sub('Chats day by day')
    box(W - M - 44, y - 2.6, 3, 3, SHIFT_COLOR.morning); text('Morning', W - M - 39, y, { size: 8, color: MUTED }); box(W - M - 18, y - 2.6, 3, 3, SHIFT_COLOR.night); text('Night', W - M - 13, y, { size: 8, color: MUTED }); y += 6
    columns(M, CW, 34, a.daily.map((d) => ({ label: fmtDate(d.date).replace(/^\w+,? /, ''), parts: [[d.Morning, SHIFT_COLOR.morning], [d.Night, SHIFT_COLOR.night]] })), Math.ceil(a.daily.length / 16))
    y += 5
  }
  if (a.hourTotal) {
    section('Busiest hours', a.days.length > 1 ? 'Average chats in each hour of the work day.' : intro, 52)
    columns(M, CW, 34, a.hours.map((h) => ({ label: hourLabel(h.hour), parts: [[h.avg, h === a.peakHour ? '#a21caf' : '#f0abfc']], tag: h === a.peakHour ? String(h.avg) : undefined })))
    if (a.peakWindow) { text(`Strongest three hours: ${hourRange(a.peakWindow.hour, 3)}, ${share(a.peakWindow.chats, a.hourTotal)}% of all chats.`, M, y, { size: 9, color: MUTED }); y += 8 }
    if (a.days.length > 1) {
      need(64); sub('Which hour on which day (average chats)'); y += 6
      const cw = (CW - 12) / a.heatHours.length
      a.heatHours.forEach((h, i) => text(hourLabel(h).replace(' ', ''), M + 12 + i * cw + cw / 2, y, { size: 6.5, color: MUTED, align: 'center' })); y += 2
      for (const r of a.heat) {
        text(r.name.slice(0, 3), M, y + 4.6, { size: 8, bold: true, color: MUTED })
        r.cells.forEach((v, i) => {
          const k = v / a.heatMax, c = [253, 244, 255].map((s, j) => Math.round(s + ([134, 25, 143][j] - s) * k))
          if (r.days) { doc.setFillColor(c[0], c[1], c[2]); doc.rect(M + 12 + i * cw, y, cw - 0.6, 6.4, 'F') }
          text(r.days ? String(Math.round(v)) : '-', M + 12 + i * cw + cw / 2 - 0.3, y + 4.3, { size: 7, color: r.days && k > 0.5 ? '#ffffff' : INK, align: 'center' })
        })
        y += 7
      }
      y += 8
    }
  }

  // ---- people
  section('Top assistants', 'Who resolved the most chats, and which online assistants worked the most shifts.', 58)
  const half = (CW - 10) / 2, top0 = y
  const board = (bx: number, title: string, color: string, rows: { name: string; value: number; note: string }[]) => {
    y = top0; sub(title, bx); y += 7
    rows.forEach((r, i) => {
      text(String(i + 1), bx, y, { size: 10, bold: true, color: MUTED }); text(r.name, bx + 6, y, { size: 9.5, bold: true, max: half - 24 }); text(num(r.value), bx + half, y, { size: 10, bold: true, align: 'right' })
      box(bx + 6, y + 1.8, half - 6, 2, GRID, 1); box(bx + 6, y + 1.8, (half - 6) * (r.value / rows[0].value), 2, color, 1)
      text(r.note, bx + 6, y + 7, { size: 7.5, color: MUTED }); y += 11.5
    })
    return y
  }
  const e1 = board(M, 'Most resolved chats', '#7c3aed', a.topResolved.map((r) => ({ name: r.p.full_name, value: r.resolved, note: `${r.avg} per shift, ${r.share}% of the team's chats` })))
  const e2 = !a.topShifts.length ? top0 : board(M + half + 10, 'Most shifts (online assistants)', '#059669', a.topShifts.map((r) => ({ name: r.p.full_name, value: r.shifts, note: `${r.morning} morning, ${r.night} night` })))
  y = Math.max(e1, e2) + 6

  const lines = a.compare.reduce((t, g) => t + g.rows.length, 0)
  section('Comparison', 'Average resolved chats per shift.', lines * 7 + a.compare.length * 4)
  const cmax = Math.max(1, ...a.compare.flatMap((g) => g.rows.map((r) => r.perShift)))
  for (const g of a.compare) {
    g.rows.forEach((r, i) => {
      if (!i) text(g.title, M, y, { size: 9, bold: true, color: MUTED })
      text(r.name, M + 32, y, { size: 9, max: 36 }); box(M + 70, y - 2.8, 62 * (r.perShift / cmax), 3.6, r.color, 1)
      text(String(r.perShift), M + 136, y, { size: 10, bold: true }); text(`${num(r.total)} chats in ${r.shifts} shifts`, W - M, y, { size: 8, color: MUTED, align: 'right' }); y += 7
    })
    y += 3
  }
  y += 5

  // ---- supervisors
  const TABLE = {
    margin: { left: M, right: M, top: 20, bottom: 18 }, theme: 'plain' as const, styles: { fontSize: 8, cellPadding: 1.7, textColor: INK, halign: 'right' as const }, columnStyles: { 0: { halign: 'left' as const, fontStyle: 'bold' as const } },
    headStyles: { fillColor: BRAND, textColor: '#ffffff', fontStyle: 'bold' as const }, alternateRowStyles: { fillColor: SOFT }, didParseCell: (c: any) => { if (c.section === 'head' && c.column.index === 0) c.cell.styles.halign = 'left' },
  }
  const disc = a.discussions
  if (disc.rows.length) {
    section('Lesson discussions', `${disc.held} held${disc.attendance == null ? '' : `, ${disc.attendance}% attendance`}${disc.participation ? `, participation ${disc.participation} out of 5` : ''}.`, 14 + disc.rows.length * 7)
    autoTable(doc, { ...TABLE, startY: y, head: [['Supervisor', 'Group', 'Held', 'Attended', 'Attendance', 'Participation', 'Feedback', 'Next discussion']],
      body: disc.rows.map((r) => [r.p.full_name, r.group, r.held, r.held ? `${r.attended} of ${r.invited}` : '-', r.attendance == null ? '-' : `${r.attendance}%`, r.participation ? `${r.participation} / 5` : '-', r.held ? `${r.feedback} of ${r.attended}` : '-', r.next ? fmtDateTime(r.next) : r.notLogged ? 'Not logged yet' : '-']) })
    y = (doc as any).lastAutoTable.finalY + 12
  }
  if (a.ranking?.length) {
    section('Supervisors', 'Their work on shift. The same numbers and score as the Supervision page.', 14 + a.ranking.length * 7)
    autoTable(doc, { ...TABLE, startY: y, head: [['Supervisor', 'Score', 'Shifts', 'Reviewed', 'Per shift', 'Coverage', 'Updates sent', 'Avg late', 'Final reports']],
      body: a.ranking.map((r) => [r.p.full_name, `${r.score}/100`, r.shifts, num(r.chats), r.perShift, r.coverage == null ? '-' : coverageLabel(r.coverage), r.updatesPct == null ? '-' : `${r.updatesPct}%`, `${r.avgLate} min`, `${r.final}/${r.finalDue}`]) })
    y = (doc as any).lastAutoTable.finalY + 12
  }

  section('What to look at next', 'Points that came out of the numbers above.', Math.max(12, a.actions.length * 12))
  if (a.actions.length) points(a.actions); else { text('Nothing needs attention in this period.', M, y, { size: 9.5 }); y += 8 }
  y += 4

  // ---- full table
  section('All assistants', 'Sorted by resolved chats.', 50)
  autoTable(doc, {
    startY: y, margin: { left: M, right: M, top: 20, bottom: 18 },
    head: [['#', 'Assistant', 'Category', 'Shifts', 'Resolved', 'Per shift', 'Target', 'Academic', 'Exam', 'Other', 'Not rev.', 'Quality']],
    body: [...a.rows].sort((p, q) => q.resolved - p.resolved || p.p.full_name.localeCompare(q.p.full_name)).map((r, i) => [i + 1, r.p.full_name, categoryLabel(r.p.category), r.shifts, num(r.resolved), r.avg, r.p.daily_resolved_target ?? '-', r.mix.academic, r.mix.exam, r.mix.other, r.mix.notReviewed, r.quality || '-'] as (string | number)[])
      .concat(a.supervisorChats.map((r) => ['', r.name, 'Supervisor', '-', num(r.resolved), '-', '-', r.mix.academic, r.mix.exam, r.mix.other, r.mix.notReviewed, '-'])),
    foot: [['', 'Team', '', a.reports.length, num(a.total), a.perShift, '', num(a.mix.academic), num(a.mix.exam), num(a.mix.other), num(a.mix.notReviewed), a.quality || '-']], showFoot: 'lastPage',
    theme: 'plain', styles: { fontSize: 8, cellPadding: 1.7, textColor: INK, halign: 'right' }, columnStyles: { 1: { halign: 'left', fontStyle: 'bold' }, 2: { halign: 'left' }, 4: { fontStyle: 'bold' } },
    headStyles: { fillColor: BRAND, textColor: '#ffffff', fontStyle: 'bold' }, footStyles: { fillColor: '#ede9fe', fontStyle: 'bold' }, alternateRowStyles: { fillColor: SOFT },
    didParseCell: (c) => { if (c.section !== 'body' && (c.column.index === 1 || c.column.index === 2)) c.cell.styles.halign = 'left' },
  })
  y = (doc as any).lastAutoTable.finalY + 9

  const notes = [
    'Resolved chats come from the daily shift reports. A shift with no report yet uses its live count.',
    `Averages per day leave out the current work day while it is still growing. This report averages ${a.days.length} day${a.days.length > 1 ? 's' : ''}.`,
    'The hour is when the assistant marked the chat resolved, not when the student wrote. Numbers of 8 or more typed at once are left out of the hours.',
    'Quality is the average of accuracy, clarity and tone in the supervisor reviews, out of 5.',
    'Discussion attendance and participation are what the supervisor logged after each discussion.',
  ]
  need(8 + notes.length * 5); sub('How the numbers are counted'); y += 5.5
  doc.setFontSize(8)
  for (const n of notes) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); const l: string[] = doc.splitTextToSize(n, CW); need(l.length * 3.8); doc.setTextColor(MUTED); doc.text(l, M, y); y += l.length * 3.8 + 0.8 }

  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setDrawColor(GRID); doc.line(M, H - 12, W - M, H - 12); text(`Productivity analysis · ${period}`, M, H - 7, { size: 8, color: MUTED }); text(`${i} / ${pages}`, W - M, H - 7, { size: 8, color: MUTED, align: 'right' }) }
  return doc
}
