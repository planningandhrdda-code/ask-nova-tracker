import { chatTypeLabel, chatTypeOf } from '../../lib/coverage'
import { realRecs } from '../../lib/coverage'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { Badge, Card, Empty, Loading, PageHeader } from '../../lib/ui'
import { fmtDateTime } from '../../lib/time'

export default function Feedback() {
  const { profile } = useAuth()
  const me = profile!
  const { data, loading } = useLoad(async () => {
    const [recs, evals, disc] = await Promise.all([
      supabase.from('supervision_records').select('*, chat_reviews(*), supervisor_shifts(profiles:supervisor_id(full_name))').eq('assistant_id', me.id).order('created_at', { ascending: false }).limit(60),
      supabase.from('monthly_evaluations').select('*').eq('assistant_id', me.id).order('month', { ascending: false }),
      supabase.from('discussion_attendance').select('*, discussion_sessions(held_at, lessons(title))').eq('assistant_id', me.id),
    ])
    return { recs: realRecs(recs.data), evals: evals.data ?? [], disc: disc.data ?? [] }
  }, [], { cache: 'feedback' })
  if (loading || !data) return <Loading />
  return (
    <>
      <PageHeader title="Feedback & Evaluations" />
      <div className="grid lg:grid-cols-2 gap-6">
        <Card title="Monthly evaluations">
          {!data.evals.length ? <Empty>No evaluations yet.</Empty> : data.evals.map((e: any) => (
            <div key={e.id} className="border-b border-slate-100 last:border-0 py-3 text-sm space-y-1">
              <div className="flex justify-between font-semibold"><span>{new Date(e.month).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>{e.student_rating && <Badge tone="purple">Students' rating {e.student_rating}</Badge>}</div>
              {e.student_support && <p><b>Student support:</b> {e.student_support}</p>}
              {e.overall_performance && <p><b>Overall:</b> {e.overall_performance}</p>}
              {e.supervisor_responsiveness && <p><b>Responsiveness:</b> {e.supervisor_responsiveness}</p>}
              {e.discussion_participation && <p><b>Discussion:</b> {e.discussion_participation}</p>}
              {e.weaknesses && <p><b>To improve:</b> {e.weaknesses}</p>}
            </div>
          ))}
        </Card>
        <Card title="Lesson discussions">
          {!data.disc.length ? <Empty>No discussion records yet.</Empty> : (
            <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Session</th><th>Lesson</th><th>Attended</th><th>Participation</th></tr></thead>
              <tbody>{data.disc.map((d: any, i: number) => <tr key={i}><td>{fmtDateTime(d.discussion_sessions?.held_at)}</td><td>{d.discussion_sessions?.lessons?.title}</td>
                <td>{d.attended ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</td><td>{d.participation ? `${d.participation}/5` : '—'}</td></tr>)}</tbody></table></div>
          )}
        </Card>
      </div>
      <Card title="Supervisor feedback history" className="mt-6">
        {!data.recs.length ? <Empty>No feedback yet.</Empty> : data.recs.map((r: any) => (
          <div key={r.id} className="border-b border-slate-100 last:border-0 py-3 text-sm">
            <div className="text-xs text-slate-400">{fmtDateTime(r.created_at)} · {r.supervisor_shifts?.profiles?.full_name} {r.acknowledged_at ? '· acknowledged' : ''}</div>
            {r.notes && <p>{r.notes}</p>}
            {r.issues && <p className="text-rose-600">Issue: {r.issues}</p>}
            {r.chat_reviews.map((c: any) => <div key={c.id} className="text-xs text-slate-500">Student ID {c.chat_ref}{chatTypeOf(c) ? ` (${chatTypeLabel(c).toLowerCase()})` : ''}: accuracy {c.accuracy ?? '—'}, clarity {c.clarity ?? '—'}, tone {c.tone ?? '—'} {c.comment && `· ${c.comment}`}</div>)}
          </div>
        ))}
      </Card>
    </>
  )
}
