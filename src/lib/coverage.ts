// An assistant is "covered" when the supervisor reviewed at least half of the chats the assistant resolved in that shift.
export const COVERAGE_SHARE = 0.5

/** How many reviews are needed for an assistant who resolved `resolved` chats (unknown count: at least 1). */
export const reviewsNeeded = (resolved: number | null | undefined) =>
  resolved == null ? 1 : Math.ceil(resolved * COVERAGE_SHARE)

export const isCovered = (reviewed: number, resolved: number | null | undefined) =>
  resolved === 0 ? true : reviewed >= reviewsNeeded(resolved)

/** "reviewed/resolved" label, e.g. "36/72"; adds "· need N" while below 50%. */
export function reviewLabel(reviewed: number, resolved: number | null | undefined) {
  const base = resolved == null ? `${reviewed} reviewed` : `${reviewed}/${resolved}`
  return isCovered(reviewed, resolved) ? base : `${base} · need ${reviewsNeeded(resolved)}`
}
