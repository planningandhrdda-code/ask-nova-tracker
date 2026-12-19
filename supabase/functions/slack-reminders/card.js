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
