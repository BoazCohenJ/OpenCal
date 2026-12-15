/** Object key order and omitted optional properties do not change a sync record. */
export function syncEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!syncEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  for (const k in oa) {
    if (oa[k] !== undefined && !syncEqual(oa[k], ob[k])) return false;
  }
  for (const k in ob) {
    if (ob[k] !== undefined && oa[k] === undefined) return false;
  }
  return true;
}
