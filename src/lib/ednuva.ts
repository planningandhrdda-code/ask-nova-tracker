import { supabase, type Profile } from './supabase'

/** One agent row from Ednuva's Support Chat KPIs export. */
export interface AgentRow { agent_name: string; resolved: number; responded: number; avg_rating: number | null; avg_first_response: string | null }

const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? Math.round(n) : 0 }
const rating = (v: unknown) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return n >= 1 && n <= 5 ? Math.round(n * 100) / 100 : null }

/** Turn a grid of cells (from Excel or pasted text) into agent rows. Finds the header row by its words.
 *  Ednuva has two layouts: Agent / Resolved / Responded / rating…, and Name / Responded Chats / Student Rating.
 *  The second has no resolved count, so its responded count is used for both. */
export function parseGrid(grid: unknown[][]): AgentRow[] {
  const norm = (x: unknown) => String(x ?? '').trim().toLowerCase()
  const h = grid.findIndex((r) => r.some((c) => /resolved|responded/.test(norm(c))) && r.some((c) => /agent|name|assistant/.test(norm(c))))
  let col = { agent: 0, resolved: 1, responded: 2, rating: 3, first: 4 }
  if (h >= 0) {
    const r = grid[h].map(norm)
    const find = (re: RegExp) => r.findIndex((c) => re.test(c))
    const resolved = find(/resolved/), responded = find(/responded/)
    col = { agent: find(/agent|name|assistant/), resolved: resolved >= 0 ? resolved : responded, responded: responded >= 0 ? responded : resolved, rating: find(/rating/), first: find(/first/) }
  }
  // Pasted without the header: three columns are Name / Responded Chats / Student Rating
  else if (grid.every((r) => r.length <= 3)) col = { agent: 0, resolved: 1, responded: 1, rating: 2, first: -1 }
  const out: AgentRow[] = []
  for (const r of grid.slice(h + 1)) {
    const name = String(r[col.agent] ?? '').trim()
    if (!name || /^(agent|total|showing)/i.test(name)) continue
    const resolved = num(r[col.resolved]), responded = num(r[col.responded])
    if (!resolved && !responded) continue
    const first = col.first >= 0 ? String(r[col.first] ?? '').trim() : ''
    out.push({ agent_name: name, resolved, responded, avg_rating: rating(r[col.rating]), avg_first_response: first && first !== 'N/A' ? first : null })
  }
  return out
}

/** Report details Ednuva writes above the table: From, To (or one "2026-12-13 to 2026-12-16" line), Total chats received / responded. */
export interface Meta { from?: string; to?: string; received?: number; responded?: number }
export function parseMeta(grid: unknown[][]): Meta {
  const m: Meta = {}
  for (const r of grid.slice(0, 15)) {
    const k = String(r[0] ?? '').trim().toLowerCase(), v = String(r[1] ?? '').trim()
    const range = k.match(/^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/)
    if (range) { m.from = range[1]; m.to = range[2] }
    else if (k === 'from' && /^\d{4}-\d{2}-\d{2}$/.test(v)) m.from = v
    else if (k === 'to' && /^\d{4}-\d{2}-\d{2}$/.test(v)) m.to = v
    else if (k.startsWith('total chats received')) m.received = num(v)
    else if (k.startsWith('total chats responded')) m.responded = num(v)
  }
  return m
}

export async function parseFile(file: File) {
  const XLSX = await import('xlsx-js-style')   // only needed when a file is uploaded
  const wb = XLSX.read(await file.arrayBuffer())
  for (const name of wb.SheetNames) {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const rows = parseGrid(grid)
    if (rows.length) return { rows, meta: parseMeta(grid) }
  }
  return { rows: [] as AgentRow[], meta: {} as Meta }
}

export const parseText = (text: string) => parseGrid(text.split(/\r?\n/).map((l) => l.split('\t')))

// ---------- Name matching ----------
const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z؀-ۿ]/g, '')
function lev(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t }
  }
  return d[b.length]
}

/** Find the team member an Ednuva agent name belongs to: saved link first, then close spelling. */
export function matchAgent(name: string, team: Profile[]): Profile | null {
  const k = key(name)
  const linked = team.find((p) => p.ednuva_name && key(p.ednuva_name) === k)
  if (linked) return linked
  const pool = team.filter((p) => p.role !== 'manager' && !p.ednuva_name)
  const exact = pool.find((p) => key(p.full_name) === k)
  if (exact) return exact
  const first = name.trim().split(/\s+/)[0].toLowerCase()
  const scored = pool.map((p) => ({ p, d: lev(key(p.full_name), k) }))
    .filter(({ p, d }) => d <= Math.max(2, Math.floor(k.length * 0.2)) && lev(p.full_name.trim().split(/\s+/)[0].toLowerCase(), first) <= 1)
    .sort((a, b) => a.d - b.d)
  if (!scored.length || (scored[1] && scored[1].d === scored[0].d)) return null
  return scored[0].p
}

// ---------- Monthly roll-up ----------
export interface EdStats { resolved: number; responded: number; rating: number | null; days: number }

/** Ednuva numbers per assistant for a date range, from imports that lie inside it.
 *  Longer imports win; an import that overlaps days already covered is skipped. Rating is weighted by resolved chats. */
export async function ednuvaFor(from: string, to: string) {
  const { data: imps } = await supabase.from('ednuva_imports').select('id, period_from, period_to').gte('period_from', from).lte('period_to', to)
  const span = (i: any) => (new Date(i.period_to).getTime() - new Date(i.period_from).getTime()) / 86400000 + 1
  const chosen: any[] = []
  for (const i of [...(imps ?? [])].sort((a, b) => span(b) - span(a)))
    if (!chosen.some((c) => i.period_from <= c.period_to && i.period_to >= c.period_from)) chosen.push(i)
  const days = chosen.reduce((s, i) => s + span(i), 0)
  const by: Record<string, EdStats> = {}
  if (!chosen.length) return { by, days, imports: chosen }
  const { data: rows } = await supabase.from('ednuva_agent_stats').select('assistant_id, resolved, responded, avg_rating').in('import_id', chosen.map((c) => c.id)).not('assistant_id', 'is', null)
  const w: Record<string, { sum: number; n: number }> = {}
  for (const r of rows ?? []) {
    const b = (by[r.assistant_id] ??= { resolved: 0, responded: 0, rating: null, days })
    b.resolved += r.resolved; b.responded += r.responded
    if (r.avg_rating != null) { const x = (w[r.assistant_id] ??= { sum: 0, n: 0 }); const wt = Math.max(1, r.resolved || r.responded); x.sum += Number(r.avg_rating) * wt; x.n += wt }
  }
  for (const id in w) by[id].rating = Math.round((w[id].sum / w[id].n) * 100) / 100
  return { by, days, imports: chosen }
}
