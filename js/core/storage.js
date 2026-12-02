const PREFIX = 'spellen:';

export function load(key, fallback) {
  const ls = globalThis.localStorage;
  let raw;
  try { raw = ls.getItem(PREFIX + key); } catch { return fallback; }
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    try { ls.removeItem(PREFIX + key); } catch { /* ignore */ }
    return fallback;
  }
}

export function save(key, value) {
  try { globalThis.localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* quota/private mode */ }
}

export function remove(key) {
  try { globalThis.localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
}
