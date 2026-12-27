// A plain reload on iPhone (Safari / Home Screen app) can load the same cached page again,
// so the "new version" banner never goes away. Open the app at a new address (?v=…)
// that no cache has seen. No waiting on anything first: on iPhone some of those calls never finish.
export function hardRefresh(build?: string) {
  const base = import.meta.env.BASE_URL
  try { if ('caches' in window) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {}) } catch { /* not available */ }
  window.location.replace(`${window.location.origin}${base}?v=${build ?? 'x'}-${Date.now()}${window.location.hash}`)
}
