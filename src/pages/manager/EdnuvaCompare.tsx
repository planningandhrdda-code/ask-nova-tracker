import { fetchAll } from '../../lib/fetchAll'
import { useMemo, useState } from 'react'
import { supabase, type Profile } from '../../lib/supabase'
import { useLoad, useTeam } from '../../lib/hooks'
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, RefreshButton, Stat, Success } from '../../lib/ui'
import { addDays, fmtDate, todayCairo } from '../../lib/time'
import { matchAgent, parseFile, parseText, type AgentRow, type Meta } from '../../lib/ednuva'
import { exportExcel } from '../../lib/export'
import { loadPastTotals } from '../../lib/pastTotals'

const KPI_URL = 'https://teacher.ednuva.com/support-chat-kpis'

/** Difference between what the assistant reported and what Ednuva counted. */
function gap(reported: number, ednuva: number) {
  const diff = reported - ednuva
  const p = ednuva ? Math.round((diff / ednuva) * 100) : reported ? 100 : 0
  const tone = Math.abs(p) <= 10 || Math.abs(diff) <= 3 ? 'green' : Math.abs(p) <= 25 ? 'amber' : 'red'
  return { diff, p, tone }
}

export default function EdnuvaCompare() {
  const team = useTeam()
  const imports = useLoad(async () => {
    const { data, error } = await supabase.from('ednuva_imports').select('*').order('period_to', { ascending: false }).order('created_at', { ascending: false }).limit(200)
    if (error) throw error
    return data ?? []
  })
  const [sel, setSel] = useState<string>('')
  const [upload, setUpload] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  if (team.loading || imports.loading) return <Loading />
  const list = imports.data ?? []
  const current = list.find((i: any) => i.id === sel) ?? list[0]

  return (
    <>
      <PageHeader title="Ednuva Compare" subtitle="Compare the resolved chats assistants reported with Ednuva's own numbers. Students' ratings from these imports fill the monthly report automatically."
        actions={<>
          {list.length > 0 && <select className="input !w-auto" value={current?.id ?? ''} onChange={(e) => setSel(e.target.value)}>
            {list.map((i: any) => <option key={i.id} value={i.id}>{i.period_from === i.period_to ? fmtDate(i.period_from) : `${fmtDate(i.period_from)} → ${fmtDate(i.period_to)}`}</option>)}
          </select>}
          <RefreshButton busy={false} onClick={() => { setMsg(null); team.reload(); imports.reload() }} />
          <button className="btn-primary" onClick={() => setUpload(true)}>Import Ednuva KPIs</button>
        </>} />
      {msg && <Success>{msg}</Success>}
      {current ? <Comparison key={current.id} imp={current} team={team.data ?? []} onChanged={() => { team.reload(); imports.reload() }}
        onDeleted={() => { setSel(''); setMsg('Import deleted.'); imports.reload() }} />
        : <Card><Empty>No Ednuva data yet. Open <a className="underline text-brand-700" href={KPI_URL} target="_blank" rel="noreferrer">Support Chat KPIs on Ednuva</a>, pick the dates, press Export Excel, then press “Import Ednuva KPIs” here.</Empty></Card>}
      <UploadModal open={upload} team={team.data ?? []} onClose={() => setUpload(false)} onSaved={(id, n) => { setUpload(false); setSel(id); setMsg(`Imported ${n} agents.`); imports.reload() }} />
    </>
  )
}

function Comparison({ imp, team, onChanged, onDeleted }: { imp: any; team: Profile[]; onChanged: () => void; onDeleted: () => void }) {
  const { data, loading, reload } = useLoad(async () => {
    const [stats, reps, past] = await Promise.all([
      supabase.from('ednuva_agent_stats').select('*').eq('import_id', imp.id),
      fetchAll((a, b) => supabase.from('assistant_daily_reports').select('assistant_id, chats_resolved').gte('work_date', imp.period_from).lte('work_date', imp.period_to).order('id').range(a, b)),
      loadPastTotals(imp.period_from, imp.period_to),
    ])
    if (stats.error) throw stats.error
    return { stats: stats.data ?? [], reps: reps.data ?? [], past }
  }, [imp.id])
  const [err, setErr] = useState<string | null>(null)
  if (loading || !data) return <Loading />

  const assistants = team.filter((p) => p.role === 'assistant' && p.active)
  const rows = assistants.map((a) => {
    const ed = data.stats.filter((s: any) => s.assistant_id === a.id)
    const reported = data.reps.filter((r: any) => r.assistant_id === a.id).reduce((s: number, r: any) => s + r.chats_resolved, 0)
      + data.past.rows.filter((x) => x.assistant_id === a.id).reduce((s, x) => s + x.chats, 0)
    const edRes = ed.reduce((s: number, r: any) => s + r.resolved, 0)
    const rating = ed.find((r: any) => r.avg_rating != null)?.avg_rating ?? null
    return { a, reported, ed: ed.length ? edRes : null, responded: ed.reduce((s: number, r: any) => s + r.responded, 0), rating, first: ed[0]?.avg_first_response ?? null }
  }).sort((x, y) => Math.abs(y.reported - (y.ed ?? 0)) - Math.abs(x.reported - (x.ed ?? 0)))
  const unlinked = data.stats.filter((s: any) => !s.assistant_id).sort((a: any, b: any) => b.resolved - a.resolved)
  const totRep = rows.reduce((s, r) => s + r.reported, 0)
  const totEd = rows.reduce((s, r) => s + (r.ed ?? 0), 0)
  const flagged = rows.filter((r) => r.ed != null && gap(r.reported, r.ed).tone !== 'green').length
  // Ednuva's shorter file has responded chats only, saved as both numbers: name the column after what it really is
  const respondedOnly = data.stats.length > 0 && data.stats.every((s: any) => s.resolved === s.responded)
  const edLabel = respondedOnly ? 'Ednuva responded' : 'Ednuva resolved'
  const single = imp.period_from === imp.period_to

  async function link(agent: string, id: string) {
    setErr(null)
    if (id) {
      const p = await supabase.from('profiles').update({ ednuva_name: agent }).eq('id', id)
      if (p.error) return setErr(p.error.message)
    }
    const r = await supabase.from('ednuva_agent_stats').update({ assistant_id: id || null }).eq('agent_name', agent)
    if (r.error) return setErr(r.error.message)
    reload(); onChanged()
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Reported by assistants" value={totRep.toLocaleString()} hint="resolved chats on this site" />
        <Stat label={edLabel} value={totEd.toLocaleString()} hint="linked assistants only" />
        <Stat label="Difference" value={(totRep - totEd).toLocaleString()} tone={gap(totRep, totEd).tone === 'green' ? 'good' : gap(totRep, totEd).tone === 'amber' ? 'warn' : 'bad'} hint={`${gap(totRep, totEd).p}%`} />
        <Stat label="Assistants to check" value={flagged} tone={flagged ? 'warn' : 'good'} hint="more than 10% off" />
      </div>
      {single && <p className="text-xs text-slate-500">Tip: night-shift chats after midnight count on the next day in Ednuva but on the shift's start day here, so single-day numbers can differ a little. Weekly or monthly imports compare more fairly.</p>}
      {data.past.rows.length > 0 && <p className="text-xs text-slate-500">Reported includes the totals of {data.past.period}, before this site was in use. Those came from Ednuva, so they match it.</p>}
      {data.past.partial && <p className="text-xs text-slate-500">These dates cover only part of {data.past.partial}, before this site was in use. Those days are not in Reported, so it looks lower than Ednuva.</p>}
      <ErrorBox error={err} />

      <Card title="Assistants" actions={<button className="btn-secondary !py-1" onClick={() => exportExcel(`ednuva-compare-${imp.period_from}-to-${imp.period_to}`, [{ name: 'Compare', rows: rows.map((r) => ({ Assistant: r.a.full_name, 'Reported (site)': r.reported, [edLabel]: r.ed ?? '', Difference: r.ed == null ? '' : r.reported - r.ed, 'Difference %': r.ed == null ? '' : gap(r.reported, r.ed).p, ...(respondedOnly ? {} : { 'Ednuva responded': r.responded }), "Students' rating": r.rating ?? '', 'Avg first response': r.first ?? '' })) }])}>Excel</button>}>
        <div className="overflow-x-auto">
          <table className="table w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th className="py-2">Assistant</th><th>Reported</th><th>{edLabel}</th><th>Difference</th>{!respondedOnly && <th>Ednuva responded</th>}<th>Students' rating</th><th>First response</th></tr></thead>
            <tbody>{rows.map((r) => {
              const g = r.ed == null ? null : gap(r.reported, r.ed)
              return (
                <tr key={r.a.id} className="border-t border-slate-100">
                  <td className="py-2 font-medium">{r.a.full_name}{r.a.ednuva_name && r.a.ednuva_name !== r.a.full_name && <span className="block text-xs text-slate-400">Ednuva: {r.a.ednuva_name}</span>}</td>
                  <td>{r.reported}</td>
                  <td>{r.ed ?? <span className="text-slate-400">not on Ednuva file</span>}</td>
                  <td>{g ? <Badge tone={g.tone}>{g.diff > 0 ? '+' : ''}{g.diff} ({g.p > 0 ? '+' : ''}{g.p}%)</Badge> : '—'}</td>
                  {!respondedOnly && <td>{r.ed == null ? '—' : r.responded}</td>}
                  <td>{r.rating ?? '—'}</td>
                  <td>{r.first ?? '—'}</td>
                </tr>)
            })}</tbody>
          </table>
        </div>
        <p className="text-xs text-slate-400 mt-3"><b>+</b> means the assistant reported more than Ednuva counted; <b>−</b> means fewer. Green is within 10% (or 3 chats), amber up to 25%, red more.</p>
      </Card>

      {unlinked.length > 0 && (
        <Card title={`Ednuva agents not linked to anyone (${unlinked.length})`}>
          <p className="text-sm text-slate-500 mb-3">Pick who each Ednuva name belongs to. The link is remembered for future imports. Shared accounts like “Academic Assistant7” can stay unlinked.</p>
          <div className="space-y-2">{unlinked.map((s: any) => (
            <div key={s.agent_name} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="w-56 font-medium">{s.agent_name}</span>
              <span className="text-slate-500 w-40">{s.resolved} {respondedOnly ? 'responded' : 'resolved'} · {s.avg_rating ?? '—'}★</span>
              <select className="input !w-auto" defaultValue="" onChange={(e) => e.target.value && link(s.agent_name, e.target.value)}>
                <option value="">Link to…</option>
                {team.filter((p) => p.role !== 'manager' && p.active).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </div>))}
          </div>
        </Card>
      )}

      <div className="flex justify-between items-center text-xs text-slate-400">
        <span>Imported {new Date(imp.created_at).toLocaleString('en-GB')}{imp.file_name ? ` from ${imp.file_name}` : ''}.</span>
        <button className="text-rose-600 underline" onClick={async () => { if (!window.confirm('Delete this import?')) return; const r = await supabase.from('ednuva_imports').delete().eq('id', imp.id); if (r.error) setErr(r.error.message); else onDeleted() }}>Delete this import</button>
      </div>
    </div>
  )
}

function UploadModal({ open, team, onClose, onSaved }: { open: boolean; team: Profile[]; onClose: () => void; onSaved: (id: string, n: number) => void }) {
  const yesterday = addDays(todayCairo(), -1)
  const [from, setFrom] = useState(yesterday)
  const [to, setTo] = useState(yesterday)
  const [rows, setRows] = useState<AgentRow[] | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [meta, setMeta] = useState<Meta>({})
  const [paste, setPaste] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const matched = useMemo(() => (rows ?? []).map((r) => ({ r, p: matchAgent(r.agent_name, team) })), [rows, team])

  const reset = () => { setRows(null); setFileName(null); setMeta({}); setPaste(''); setErr(null) }
  async function save() {
    if (!rows?.length) return
    if (to < from) return setErr('The "To" date is before the "From" date.')
    setBusy(true); setErr(null)
    const imp = await supabase.from('ednuva_imports').insert({ period_from: from, period_to: to, file_name: fileName, chats_received: meta.received ?? null, chats_responded: meta.responded ?? rows.reduce((s, r) => s + r.responded, 0) }).select('id').single()
    if (imp.error) { setBusy(false); return setErr(imp.error.message) }
    const seen = new Set<string>()
    const stats = matched.filter(({ r }) => !seen.has(r.agent_name) && seen.add(r.agent_name)).map(({ r, p }) => ({ import_id: imp.data.id, ...r, assistant_id: p?.id ?? null }))
    const ins = await supabase.from('ednuva_agent_stats').insert(stats)
    if (ins.error) {
      await supabase.from('ednuva_imports').delete().eq('id', imp.data.id)
      setBusy(false); return setErr(ins.error.message)
    }
    // Same dates imported again replaces the old import, once the new one is saved.
    const old = await supabase.from('ednuva_imports').delete().eq('period_from', from).eq('period_to', to).neq('id', imp.data.id)
    setBusy(false)
    if (old.error) return setErr('Saved, but the older import for these dates could not be removed: ' + old.error.message)
    reset(); onSaved(imp.data.id, stats.length)
  }

  return (
    <Modal open={open} onClose={() => { reset(); onClose() }} title="Import Ednuva KPIs">
      <div className="space-y-4">
        <ol className="text-sm text-slate-600 list-decimal pl-5 space-y-1">
          <li>Open <a className="underline text-brand-700" href={KPI_URL} target="_blank" rel="noreferrer">Support Chat KPIs</a> on Ednuva.</li>
          <li>Pick the From / To dates, press Apply filters, then Export Excel.</li>
          <li>Choose that file here. The dates are read from the file (if you paste the table instead, set them below).</li>
        </ol>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Ednuva Excel file">
          <input type="file" accept=".xlsx,.xls,.csv" className="block text-sm" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return
            setErr(null)
            try {
              const { rows: r, meta: m } = await parseFile(f); setRows(r); setFileName(f.name); setMeta(m)
              if (m.from) setFrom(m.from)
              if (m.to) setTo(m.to)
              if (!r.length) setErr('No agent rows found in this file. Is it the Support Chat KPIs export?')
            }
            catch (x: any) { setErr('Could not read the file: ' + x.message) }
          }} />
        </Field>
        <Field label="…or paste the agents table">
          <textarea className="input" rows={3} placeholder="Agent	Resolved	Responded	Average rating" value={paste} onChange={(e) => { setPaste(e.target.value); const r = parseText(e.target.value); setRows(r); setFileName(null); setMeta({}) }} />
        </Field>
        <ErrorBox error={err} />
        {rows && rows.length > 0 && (
          <div>
            {meta.from && <div className="text-xs text-slate-500 mb-1">File covers {fmtDate(meta.from)} → {fmtDate(meta.to)}{meta.received != null ? ` · ${meta.received} chats received, ${meta.responded} responded` : ''}</div>}
            <div className="text-sm font-semibold mb-1">{rows.length} active agents found · {matched.filter((m) => m.p).length} matched to the team</div>
            <div className="max-h-60 overflow-y-auto border border-slate-100 rounded-lg">
              <table className="w-full text-xs"><tbody>{matched.map(({ r, p }) => (
                <tr key={r.agent_name} className="border-t border-slate-100">
                  <td className="px-2 py-1">{r.agent_name}</td><td>{r.resolved}</td><td>{r.avg_rating ?? '—'}</td>
                  <td className="px-2">{p ? <span className="text-emerald-700">→ {p.full_name}</span> : <span className="text-slate-400">not matched</span>}</td>
                </tr>))}</tbody></table>
            </div>
            <p className="text-xs text-slate-400 mt-1">Unmatched names can be linked after saving.</p>
          </div>
        )}
        <button className="btn-primary" disabled={!rows?.length || busy} onClick={save}>{busy ? 'Saving…' : 'Save import'}</button>
      </div>
    </Modal>
  )
}
