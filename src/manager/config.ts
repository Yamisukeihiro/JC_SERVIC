// Only these two validated public values can be embedded in the Manager entry.
export function managerConfig(url?: string, key?: string) {
  if (!url && !key) return null;
  if (!url || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
    throw new Error('Manager nécessite une URL et une clé publique sb_publishable_.');
  }
  const origin = new URL(url);
  const local = origin.protocol === 'http:' && origin.hostname === '127.0.0.1';
  if ((!local && origin.protocol !== 'https:') || origin.origin !== url.replace(/\/$/, '')) {
    throw new Error('Indiquez uniquement l’origine HTTPS du projet Supabase.');
  }
  return {url: origin.origin, key: key!};
}
