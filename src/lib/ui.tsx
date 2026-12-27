import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { chatTypeCounts } from './coverage'

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-100">
          <h2 className="font-semibold text-slate-800">{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function Stat({ label, value, hint, tone = 'default' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad' }) {
  const tones = { default: 'text-slate-900', good: 'text-emerald-600', warn: 'text-amber-600', bad: 'text-rose-600' }
  return (
    <div className="card px-4 py-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${tones[tone]}`}>{value}</div>
      {hint && <div className="text-xs text-slate-400 mt-0.5">{hint}</div>}
    </div>
  )
}

const badgeTones: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  amber: 'bg-amber-50 text-amber-700 ring-amber-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  purple: 'bg-brand-50 text-brand-700 ring-brand-200',
  gray: 'bg-slate-100 text-slate-600 ring-slate-200',
}
export function Badge({ tone = 'gray', children }: { tone?: keyof typeof badgeTones | string; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${badgeTones[tone] ?? badgeTones.gray}`}>{children}</span>
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="text-sm text-slate-400 py-6 text-center">{children}</div>
export const Loading = () => <div className="text-sm text-slate-400 py-6 text-center">Loading…</div>
export const ErrorBox = ({ error }: { error: string | null }) => error ? <div className="rounded-lg bg-rose-50 text-rose-700 text-sm px-3 py-2 my-2">{error}</div> : null
/** Shown in place of a page whose data could not be loaded. */
export const LoadError = ({ error, onRetry }: { error: string; onRetry: () => void }) => <div className="card p-6 text-center"><ErrorBox error={`Could not load this page: ${error}`} /><button className="btn-primary mt-2" onClick={onRetry}>Try again</button></div>
export const RefreshButton = ({ busy, onClick }: { busy: boolean; onClick: () => void }) => <button className="btn-secondary" disabled={busy} onClick={onClick}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /> {busy ? 'Refreshing…' : 'Refresh'}</button>
export const Success = ({ children }: { children: ReactNode }) => <div className="rounded-lg bg-emerald-50 text-emerald-700 text-sm px-3 py-2 my-2">{children}</div>

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="text-xs text-slate-400 mt-1 block">{hint}</span>}</label>
}

export function Rating({ value, onChange, label }: { value: number | null; onChange: (v: number) => void; label?: string }) {
  return (
    <div>
      {label && <span className="label">{label}</span>}
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} onClick={() => onChange(n)}
            className={`h-8 w-8 rounded-md text-sm font-semibold border ${value && n <= value ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-500 border-slate-300 hover:border-brand-500'}`}>{n}</button>
        ))}
      </div>
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className={`card w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} mt-10`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none">×</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export const shiftBadge = (s?: string | null) =>
  s === 'morning' ? <Badge tone="amber">Morning</Badge> : s === 'night' ? <Badge tone="blue">Night</Badge> : s === 'off' ? <Badge>Off</Badge> : <span className="text-slate-300">—</span>

export const categoryLabel = (c?: string | null) => (c === 'on_ground' ? 'On-ground' : c === 'online' ? 'Online' : '—')

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
export const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : 0)

/** Small coloured counts of review types: Total · Academic · Exam correction (corrected / not) · Other. */
export function ChatTypeChips({ reviews }: { reviews: any[] }) {
  if (!reviews.length) return null
  const c = chatTypeCounts(reviews)
  const other = c.nonAcademic - c.exam
  const chip = (cls: string, label: ReactNode) => <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${cls}`}>{label}</span>
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chip('bg-slate-100 text-slate-700 ring-slate-200', `Total ${reviews.length}`)}
      {chip('bg-sky-50 text-sky-700 ring-sky-200', `Academic ${c.academic}`)}
      {chip('bg-amber-50 text-amber-700 ring-amber-200', <>Exam correction {c.exam}{c.exam > 0 && <span className="font-normal"> (✓ {c.corrected} · ✗ {c.notCorrected})</span>}</>)}
      {chip('bg-slate-50 text-slate-600 ring-slate-200', `Other ${other}`)}
    </div>
  )
}
