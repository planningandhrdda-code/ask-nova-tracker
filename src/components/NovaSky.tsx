import type { ReactNode } from 'react'

// The picture behind signing in: a nova (exploding star) around the app icon, with the work orbiting it.
// Everything is drawn from a fixed seed, so it looks the same each time and needs no image files.
let seed = 11
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const rad = (deg: number) => (deg * Math.PI) / 180
const C = 400 // centre of the 800 × 800 drawing
const pt = (r: number, a: number) => `${(C + r * Math.cos(a)).toFixed(1)} ${(C + r * Math.sin(a)).toFixed(1)}`

const RAYS = Array.from({ length: 48 }, (_, i) => {
  const a = rad(i * 7.5), len = 150 + rnd() * 190, w = i % 2 ? 0.018 : 0.034
  return { d: `M${C} ${C}L${pt(len, a - w)}L${pt(len * 1.12, a)}L${pt(len, a + w)}Z`, fill: ['#ff7ac8', '#ffb35c', '#b79bff', '#fff'][i % 4], opacity: 0.25 + rnd() * 0.5 }
})
const STARS = Array.from({ length: 90 }, () => ({ left: rnd() * 100, top: rnd() * 100, size: 1 + rnd() * 2.4, opacity: 0.2 + rnd() * 0.6 }))

const ORBITS = { a: [330, -18], b: [270, 28], c: [372, 64] } as const
const onOrbit = (o: keyof typeof ORBITS, deg: number) => {
  const [r, tilt] = ORBITS[o], x = r * Math.cos(rad(deg)), y = r * 0.42 * Math.sin(rad(deg)), t = rad(tilt)
  return `translate(${(C + x * Math.cos(t) - y * Math.sin(t)).toFixed(1)} ${(C + x * Math.sin(t) + y * Math.cos(t)).toFixed(1)})`
}
const PLANETS = [
  { at: onOrbit('a', 200), fill: '#ff5fae', icon: 'M-10 -8h20v13h-11l-6 5v-5h-3Z' },                                                   // chat
  { at: onOrbit('a', 335), fill: '#f59e0b', icon: 'M-10 8l7 -8 5 4 8 -11M4 -7h6v6' },                                                  // progress
  { at: onOrbit('b', 150), fill: '#14b8a6', icon: 'M0 -6c-4 -3 -8 -3 -11 -2v14c3 -1 7 -1 11 2c4 -3 8 -3 11 -2v-14c-3 -1 -7 -1 -11 2v14' }, // lesson
  { at: onOrbit('c', 255), fill: '#3b82f6', icon: 'M-9 0l6 7L10 -7' },                                                                 // resolved
  { at: onOrbit('c', 60), fill: '#a855f7', icon: 'M0 -10l3 6.5 7 .8 -5 5 1.2 7L0 6l-6.2 3.3 1.2 -7 -5 -5 7 -.8Z' },                    // review
]

function Nova({ className = '' }: { className?: string }) {
  return (
    <div className={`relative aspect-square ${className}`} aria-hidden="true">
      {/* The rays turn very slowly. They are their own layer, so this costs phones almost nothing. */}
      <svg viewBox="0 0 800 800" className="absolute inset-0 h-full w-full overflow-visible will-change-transform motion-safe:animate-[spin_240s_linear_infinite]">
        {RAYS.map((r, i) => <path key={i} {...r} />)}
      </svg>
      <svg viewBox="0 0 800 800" className="absolute inset-0 h-full w-full overflow-visible">
        <defs><radialGradient id="nova-glow"><stop offset="0" stopColor="#fff" /><stop offset=".45" stopColor="#ffe2f4" stopOpacity=".75" /><stop offset="1" stopColor="#ff9ad5" stopOpacity="0" /></radialGradient></defs>
        <circle cx={C} cy={C} r="170" fill="url(#nova-glow)" />
        {Object.values(ORBITS).map(([r, t]) => <ellipse key={t} cx={C} cy={C} rx={r} ry={r * 0.42} transform={`rotate(${t} ${C} ${C})`} fill="none" stroke="#cbb8ff" strokeOpacity=".45" strokeWidth="1.6" />)}
        <image href={import.meta.env.BASE_URL + 'favicon.svg?v=2'} x={C - 74} y={C - 74} width="148" height="148" />
        {PLANETS.map((p) => (
          <g key={p.fill} transform={p.at}>
            <circle r="34" fill={p.fill} /><path d="M0 -34A34 34 0 0 1 0 34A48 48 0 0 0 0 -34" opacity=".14" />
            <path d={p.icon} transform="scale(1.45)" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>))}
      </svg>
    </div>
  )
}

/** Full-screen night sky with the nova: above the content on a phone, beside it on a computer. */
export default function NovaSky({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#170c3a] text-white">
      <div className="fixed inset-0 bg-[#170c3a] bg-[radial-gradient(circle_at_50%_22%,#8b2fb8,#4b1d8f_38%,#170c3a_85%)] lg:bg-[radial-gradient(circle_at_30%_50%,#8b2fb8,#4b1d8f_32%,#170c3a_78%)]" aria-hidden="true">
        <div className="absolute inset-x-0 top-0 h-[33%] lg:right-[42%] lg:h-full">
          {STARS.map((s, i) => <span key={i} className="absolute rounded-full bg-white" style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, opacity: s.opacity }} />)}
        </div>
      </div>
      <div className="relative mx-auto flex min-h-dvh max-w-7xl flex-col items-center justify-center gap-3 px-6 pb-6 pt-2 lg:grid lg:grid-cols-[1.25fr_1fr] lg:gap-10 lg:py-8">
        {/* On a phone the nova takes the height the form leaves, so signing in needs no scrolling. */}
        <Nova className="-mb-2 w-[min(88vw,max(215px,calc(100dvh-452px)))] shrink-0 lg:mb-0 lg:w-[min(100%,88dvh)] lg:justify-self-center" />
        <div className="w-full max-w-sm lg:max-w-[390px]">{children}</div>
      </div>
    </div>
  )
}
