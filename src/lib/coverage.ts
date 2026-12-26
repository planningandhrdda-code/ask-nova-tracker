/** Coverage % = chats reviewed ÷ chats resolved (rounded down, at most 100). Null when nothing was resolved yet. */
export const coveragePct = (reviewed: number, resolved: number) =>
  resolved > 0 ? Math.min(100, Math.floor((reviewed * 100) / resolved)) : null
export const coverageLabel = (c: number | null) => (c == null ? '—' : `${c}%`)
/** Coverage colour (manager's rule): 85–100% green, 75–85% yellow, under 75% red. */
export const coverageTone = (c: number | null): 'default' | 'good' | 'warn' | 'bad' =>
  c == null ? 'default' : c >= 85 ? 'good' : c >= 75 ? 'warn' : 'bad'

/** Badge colour for one assistant, same bands. Unknown resolved count: green once anything is reviewed. */
export const reviewTone = (reviewed: number, resolved: number | null | undefined): 'green' | 'amber' | 'red' => {
  if (resolved == null) return reviewed ? 'green' : 'red'
  return ({ default: 'green', good: 'green', warn: 'amber', bad: 'red' } as const)[coverageTone(coveragePct(reviewed, resolved))]
}
/** An assistant counts as supervised from 75% (the alert in run_alerts() uses the same rule). */
export const isCovered = (reviewed: number, resolved: number | null | undefined) => reviewTone(reviewed, resolved) !== 'red'

/** "reviewed/resolved" label, e.g. "36/72". */
export function reviewLabel(reviewed: number, resolved: number | null | undefined) {
  return resolved == null ? `${reviewed} reviewed` : `${reviewed}/${resolved}`
}

/** Supervisor review type of a chat: Academic question / Exam correction / Other (older rows only have is_academic). */
export type ChatType = 'academic' | 'exam' | 'other'
export const chatTypeOf = (c: { chat_type?: string | null; is_academic?: boolean | null }): ChatType | null =>
  (c.chat_type as ChatType) ?? (c.is_academic == null ? null : c.is_academic ? 'academic' : 'other')
export const CHAT_TYPE_LABEL: Record<ChatType, string> = { academic: 'Academic question', exam: 'Exam correction', other: 'Other' }
export const chatTypeLabel = (c: any) => { const t = chatTypeOf(c); return !t ? '—' : t === 'exam' && c.exam_corrected != null ? `${CHAT_TYPE_LABEL[t]} · ${c.exam_corrected ? 'corrected' : 'not corrected'}` : CHAT_TYPE_LABEL[t] }
/** "Academic 80 · Non-academic 30 (exam correction 12)" */
export function chatTypeCounts(reviews: any[]) {
  const t = reviews.map(chatTypeOf)
  const ac = t.filter((x) => x === 'academic').length, ex = t.filter((x) => x === 'exam').length, ot = t.filter((x) => x === 'other').length
  const corrected = reviews.filter((c, i) => t[i] === 'exam' && c.exam_corrected === true).length
  const notCorrected = reviews.filter((c, i) => t[i] === 'exam' && c.exam_corrected === false).length
  return { academic: ac, nonAcademic: ex + ot, exam: ex, corrected, notCorrected,
    text: `Academic ${ac} · Non-academic ${ex + ot} (exam correction ${ex}${ex ? `: ${corrected} corrected, ${notCorrected} not corrected` : ''})` }
}

/** A supervision record only counts if it has a chat review or a note (empty ones are left over from deleted reviews). */
export const realRecs = <T extends { chat_reviews?: any[]; notes?: string | null; issues?: string | null }>(recs: T[] | null | undefined): T[] =>
  (recs ?? []).filter((r) => (r.chat_reviews ? r.chat_reviews.length > 0 : true) || !!r.notes || !!r.issues)
export const cleanShift = <T extends { supervision_records?: any[] } | null | undefined>(s: T): T =>
  s ? ({ ...s, supervision_records: realRecs(s.supervision_records) } as T) : s
