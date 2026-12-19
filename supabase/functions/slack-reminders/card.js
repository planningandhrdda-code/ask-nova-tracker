// Builds the satori element tree for the daily "Today's shifts" picture.
// Shared by the edge function (Deno) and local preview scripts (Node).
const h = (type, style, children) => ({ type, props: { style: { display: 'flex', ...style }, children } })
const txt = (s, style = {}) => h('div', style, String(s))

const ORANGE = { band: '#ea580c', soft: '#fff7ed', line: '#fed7aa', ink: '#9a3412' }
const PURPLE = { band: '#7c3aed', soft: '#f5f3ff', line: '#ddd6fe', ink: '#5b21b6' }

function chip(name, c, extra) {
  return h('div', { alignItems: 'center', gap: 8, background: '#fff', border: `2px solid ${c.line}`, borderRadius: 999, padding: '8px 18px', fontSize: 24, fontWeight: 600, color: '#0f172a' }, [
    txt(name),
    ...(extra ? [txt(extra, { fontSize: 18, fontWeight: 700, color: c.ink, background: c.soft, borderRadius: 999, padding: '2px 10px' })] : []),
  ])
}

function row(label, people, c, bold) {
  return h('div', { flexDirection: 'column', gap: 10, padding: '14px 0', borderTop: `1px solid ${c.line}` }, [
    h('div', { alignItems: 'center', gap: 10 }, [
      txt(label, { fontSize: 22, fontWeight: 800, color: bold ? c.ink : '#475569', textTransform: 'uppercase', letterSpacing: 1 }),
      txt(String(people.length), { fontSize: 20, fontWeight: 700, color: '#fff', background: bold ? c.band : '#94a3b8', borderRadius: 999, padding: '0 12px' }),
    ]),
    h('div', { flexWrap: 'wrap', gap: 10 }, people.length ? people.map((p) => chip(p.name, c, p.tag)) : [txt('—', { fontSize: 24, color: '#94a3b8' })]),
  ])
}

function block(title, time, rows, c, total) {
  return h('div', { flexDirection: 'column', background: c.soft, borderRadius: 24, overflow: 'hidden', border: `2px solid ${c.line}` }, [
    h('div', { background: c.band, color: '#fff', padding: '16px 28px', alignItems: 'center', justifyContent: 'space-between' }, [
      h('div', { alignItems: 'baseline', gap: 16 }, [txt(title, { fontSize: 34, fontWeight: 800 }), txt(time, { fontSize: 24, fontWeight: 600, opacity: 0.9 })]),
      txt(`${total} assistants`, { fontSize: 22, fontWeight: 700, background: 'rgba(255,255,255,0.2)', borderRadius: 999, padding: '4px 16px' }),
    ]),
    h('div', { flexDirection: 'column', padding: '4px 28px 14px' }, rows),
  ])
}

/**
 * @param {{dateLabel:string, morning?:{sup:{name:string,tag?:string}[], office:{name:string,tag?:string}[], online:{name:string}[]}, night?:{sup:{name:string,tag?:string}[], till3:{name:string}[], till1:{name:string}[]}}} d
 */
export function dayCard(d) {
  const blocks = []
  if (d.morning) {
    const m = d.morning
    const rows = [row('Supervisors', m.sup, ORANGE, true)]
    if (m.office.length) rows.push(row('Office team (full time)', m.office, ORANGE))
    rows.push(row('Online assistants', m.online, ORANGE))
    blocks.push(block('MORNING', '9 AM – 6 PM', rows, ORANGE, m.office.length + m.online.length))
  }
  if (d.night) {
    const n = d.night
    blocks.push(block('NIGHT', '8 PM – 3 AM', [
      row('Supervisors', n.sup, PURPLE, true),
      row('Until 3 AM', n.till3, PURPLE),
      row('Until 1 AM', n.till1, PURPLE),
    ], PURPLE, n.till3.length + n.till1.length))
  }
  return h('div', { width: 1200, flexDirection: 'column', gap: 24, padding: 36, background: '#ffffff', fontFamily: 'Inter' }, [
    h('div', { alignItems: 'center', justifyContent: 'space-between' }, [
      h('div', { flexDirection: 'column' }, [
        txt('Ask Nova · Today\u2019s shifts', { fontSize: 44, fontWeight: 800, color: '#0f172a' }),
        txt(d.dateLabel, { fontSize: 28, fontWeight: 600, color: '#64748b' }),
      ]),
      txt('Check in on the app when you start', { fontSize: 20, fontWeight: 600, color: '#0f766e', background: '#ccfbf1', borderRadius: 999, padding: '8px 18px' }),
    ]),
    ...blocks,
  ])
}

// ---------- end-of-shift "Shift stars" thank-you picture ----------
const GOLD = { ring: '#f59e0b', soft: '#fffbeb', ink: '#92400e', medal: 'linear-gradient(135deg, #fde68a, #f59e0b)' }
const SILVER = { ring: '#94a3b8', soft: '#f8fafc', ink: '#334155', medal: 'linear-gradient(135deg, #f1f5f9, #94a3b8)' }

function stat(label, value, c, size = 30) {
  return h('div', { flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#fff', borderRadius: 16, padding: '12px 10px', flex: 1, border: `1px solid ${c.ring}55` }, [
    txt(value, { fontSize: size, fontWeight: 800, color: '#0f172a' }),
    txt(label, { fontSize: 16, fontWeight: 600, color: '#64748b', marginTop: 2, textAlign: 'center' }),
  ])
}

function starRow(p, rank) {
  const c = rank === 1 ? GOLD : SILVER
  return h('div', { flexDirection: 'column', gap: 16, background: c.soft, border: `3px solid ${c.ring}`, borderRadius: 28, padding: '24px 28px' }, [
    h('div', { alignItems: 'center', gap: 20 }, [
      h('div', { width: 84, height: 84, borderRadius: 999, backgroundImage: c.medal, alignItems: 'center', justifyContent: 'center', border: '4px solid #fff', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }, [txt(`#${rank}`, { fontSize: 34, fontWeight: 800, color: c.ink })]),
      h('div', { flexDirection: 'column', flex: 1 }, [
        txt(p.name, { fontSize: 40, fontWeight: 800, color: '#0f172a' }),
        txt(rank === 1 ? 'Top resolver of the shift' : 'Second top resolver', { fontSize: 20, fontWeight: 700, color: c.ink }),
      ]),
      h('div', { flexDirection: 'column', alignItems: 'flex-end' }, [
        txt(String(p.resolved), { fontSize: 64, fontWeight: 800, color: c.ink, lineHeight: 1 }),
        txt('chats resolved', { fontSize: 18, fontWeight: 700, color: '#64748b' }),
      ]),
    ]),
    h('div', { gap: 12 }, [
      stat('of the shift\u2019s chats', `${p.share}%`, c),
      stat('check in \u2013 check out', p.inOut, c, 24),
      stat('time worked', p.worked, c),
      stat(p.reviews ? `quality score \u00b7 ${p.reviews} reviewed` : 'quality score', p.score ? `${p.score} / 5` : '\u2014', c),
    ]),
  ])
}

/** @param {{title:string, dateLabel:string, shiftLabel:string, stars:any[], total:number, people:number, dark:boolean}} d */
export function starsCard(d) {
  const bg = d.dark ? 'linear-gradient(160deg, #1e1b4b 0%, #4c1d95 100%)' : 'linear-gradient(160deg, #fff7ed 0%, #fde68a 100%)'
  const ink = d.dark ? '#fff' : '#0f172a'
  const sub = d.dark ? '#c4b5fd' : '#9a3412'
  return h('div', { width: 1200, flexDirection: 'column', gap: 24, padding: 40, backgroundImage: bg, fontFamily: 'Inter' }, [
    h('div', { flexDirection: 'column', alignItems: 'center', gap: 6 }, [
      txt('SHIFT STARS', { fontSize: 22, fontWeight: 800, letterSpacing: 6, color: sub }),
      txt(d.title, { fontSize: 50, fontWeight: 800, color: ink, textAlign: 'center' }),
      txt(`${d.shiftLabel} \u00b7 ${d.dateLabel}`, { fontSize: 24, fontWeight: 600, color: sub }),
    ]),
    ...d.stars.map((p, i) => starRow(p, i + 1)),
    h('div', { justifyContent: 'center' }, [
      txt(`The whole team resolved ${d.total} chats this shift (${d.people} assistants). Thank you all!`, { fontSize: 22, fontWeight: 700, color: ink, background: d.dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.7)', borderRadius: 999, padding: '10px 24px' }),
    ]),
  ])
}
