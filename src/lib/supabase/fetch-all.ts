// Supabase (PostgREST) returns at most 1000 rows per request, whatever
// .limit() says. Page through with .range() so big tables come back whole.
// The builder must use a stable order (e.g. occurred_at + id) so pages don't overlap.

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function fetchAllRows<T>(
  page: (from: number, to: number) => Page<T>,
  opts: { pageSize?: number; max?: number } = {}
): Promise<T[]> {
  const size = opts.pageSize ?? 1000;
  const max = opts.max ?? 100_000;
  const out: T[] = [];
  for (let from = 0; from < max; from += size) {
    const { data, error } = await page(from, Math.min(from + size, max) - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}
