/** The server returns at most 1000 rows per request (and ignores bigger .limit()).
 *  fetchAll pages through with .range() until everything is loaded. The query must have a stable .order(). */
export async function fetchAll<T = any>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>, size = 1000): Promise<{ data: T[]; error: any }> {
  const out: T[] = []
  for (let i = 0; ; i += size) {
    const { data, error } = await page(i, i + size - 1)
    if (error) return { data: out, error }
    out.push(...(data ?? []))
    if (!data || data.length < size) return { data: out, error: null }
  }
}
