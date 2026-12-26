import type { ReactNode } from 'react'

export const initials = (n?: string) => (n ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

/** Progress ring with a label in the middle. */
export function Ring({ value, size = 56, light, label, tone }: { value: number; size?: number; light?: boolean; label?: string; tone?: 'default' | 'good' | 'warn' | 'bad' }) {
  const r = (size - 8) / 2; const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} className={light ? 'stroke-white/25' : 'stroke-slate-100'} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)}
          className={`transition-all duration-700 ${light ? 'stroke-white' : tone && tone !== 'default' ? { good: 'stroke-emerald-500', warn: 'stroke-amber-400', bad: 'stroke-rose-500' }[tone] : value >= 100 ? 'stroke-emerald-500' : 'stroke-brand-500'}`} />
      </svg>
      <div className={`absolute inset-0 flex items-center justify-center font-bold ${size < 52 ? 'text-[11px]' : 'text-sm'} ${light ? 'text-white' : 'text-slate-700'}`}>{label ?? `${value}%`}</div>
    </div>
  )
}

// Each person keeps the same colour everywhere (picked from their name).
const FACES = ['bg-violet-600', 'bg-sky-700', 'bg-emerald-700', 'bg-amber-700', 'bg-blue-700', 'bg-teal-700', 'bg-fuchsia-700', 'bg-indigo-600']
const faceOf = (name: string) => FACES[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % FACES.length]
export function Face({ name, size = 'h-9 w-9 text-xs', faded, title }: { name?: string; size?: string; faded?: boolean; title?: string }) {
  return <span title={title ?? name} aria-hidden={!title} className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold ${size} ${faded ? 'bg-slate-200 text-slate-500' : `text-white ${faceOf(name ?? '?')}`}`}>{initials(name)}</span>
}

/** Page banner: same look as the Training plan. */
export function Hero({ tone = 'violet', eyebrow, title, subtitle, side, children }: { tone?: 'violet' | 'morning' | 'night'; eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; side?: ReactNode; children?: ReactNode }) {
  const tones = { violet: 'from-brand-600 via-violet-600 to-fuchsia-600', morning: 'from-orange-700 via-rose-600 to-fuchsia-700', night: 'from-indigo-950 via-indigo-800 to-violet-700' }
  return (
    <section className={`relative mb-6 overflow-hidden rounded-3xl bg-gradient-to-br p-5 text-white shadow-xl sm:p-6 ${tones[tone]}`}>
      <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-20 right-32 h-44 w-44 rounded-full bg-white/5" />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-60">
          {eyebrow && <div className="mb-1 flex flex-wrap items-center gap-2 text-sm text-white/85">{eyebrow}</div>}
          <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
          {subtitle && <div className="mt-1 text-sm text-white/85">{subtitle}</div>}
        </div>
        {side && <div className="flex flex-wrap gap-2">{side}</div>}
      </div>
      {children && <div className="relative mt-5">{children}</div>}
    </section>
  )
}
export const heroBtn = 'btn rounded-xl bg-white font-semibold text-brand-700 shadow hover:bg-brand-50'
export const heroBtnGhost = 'btn rounded-xl bg-white/15 font-semibold text-white ring-1 ring-white/40 hover:bg-white/25'

/** Calendar tile: month on top, day below. */
export function DateTile({ ts, tone }: { ts: string; tone: string }) {
  const part = (o: Intl.DateTimeFormatOptions) => new Date(ts).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', ...o })
  return (
    <div className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow-sm ${tone}`}>
      <span className="text-[11px] font-semibold uppercase leading-tight">{part({ month: 'short' })}</span>
      <span className="text-xl font-bold leading-none">{part({ day: 'numeric' })}</span>
    </div>
  )
}

export type Hue = 'violet' | 'sky' | 'emerald' | 'amber' | 'rose' | 'fuchsia' | 'indigo'
const HUES: Record<Hue, { tile: string; soft: string; bar: string }> = {
  violet: { tile: 'from-violet-500 to-brand-700', soft: 'from-violet-50 ring-violet-200', bar: 'bg-violet-500' },
  sky: { tile: 'from-sky-500 to-blue-600', soft: 'from-sky-50 ring-sky-200', bar: 'bg-sky-500' },
  emerald: { tile: 'from-emerald-500 to-teal-600', soft: 'from-emerald-50 ring-emerald-200', bar: 'bg-emerald-500' },
  amber: { tile: 'from-amber-500 to-orange-600', soft: 'from-amber-50 ring-amber-200', bar: 'bg-amber-500' },
  rose: { tile: 'from-rose-500 to-pink-600', soft: 'from-rose-50 ring-rose-200', bar: 'bg-rose-500' },
  fuchsia: { tile: 'from-fuchsia-500 to-purple-600', soft: 'from-fuchsia-50 ring-fuchsia-200', bar: 'bg-fuchsia-500' },
  indigo: { tile: 'from-indigo-500 to-violet-600', soft: 'from-indigo-50 ring-indigo-200', bar: 'bg-indigo-500' },
}

export function IconTile({ icon: Icon, hue, size = 18, className = 'h-9 w-9 rounded-xl' }: { icon: any; hue: Hue; size?: number; className?: string }) {
  return <span className={`inline-flex shrink-0 items-center justify-center bg-gradient-to-br text-white shadow-sm ${className} ${HUES[hue].tile}`}><Icon size={size} /></span>
}

/** Colourful number tile. meter = [value, of] draws a thin bar under the number. */
export function StatTile({ icon, hue, label, value, hint, meter }: { icon: any; hue: Hue; label: string; value: ReactNode; hint?: ReactNode; meter?: [number, number] }) {
  return (
    <div className={`min-w-0 rounded-2xl bg-gradient-to-br to-white p-4 shadow-sm ring-1 ${HUES[hue].soft}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs font-semibold text-slate-600">{label}</div>
        <IconTile icon={icon} hue={hue} />
      </div>
      <div className="mt-1 text-3xl font-bold text-slate-900">{value}</div>
      {meter && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${HUES[hue].bar}`} style={{ width: `${meter[1] ? Math.min(100, (meter[0] / meter[1]) * 100) : 0}%` }} /></div>}
      {hint && <div className="mt-1.5 text-xs text-slate-500">{hint}</div>}
    </div>
  )
}

/** Section box with a coloured icon next to its title. */
export function Panel({ icon, hue, title, actions, children, className = '' }: { icon: any; hue: Hue; title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-3 font-semibold text-slate-800"><IconTile icon={icon} hue={hue} /> <span className="min-w-0">{title}</span></h2>
        {actions}
      </div>
      {children}
    </section>
  )
}
