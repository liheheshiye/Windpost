import { getStore } from '@netlify/blobs';

export function wakeKey(piUid) {
  return `u:${piUid}`;
}

export async function readWake(piUid) {
  const store = getStore({ name: 'windpost-wake', consistency: 'strong' });
  return store.get(wakeKey(piUid), { type: 'json' });
}

export async function writeWake(piUid, data) {
  const store = getStore({ name: 'windpost-wake', consistency: 'strong' });
  await store.setJSON(wakeKey(piUid), { ...data, updatedAt: new Date().toISOString() });
}

export function defaultWake() {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return {
    balance: 0,
    state: { day, streak: 0, signedIn: false, deliveriesToday: 0, treasureWake: [] },
  };
}

/** Merge guest/local snapshot into the server ledger (union treasures, max balance & streak). */
export function mergeWake(server, local) {
  const base = server || defaultWake();
  if (!local) return base;
  const a = base.state || {}, b = local.state || {};
  const treasureWake = [...new Set([...(a.treasureWake || []), ...(b.treasureWake || [])])].slice(0, 64);
  const balance = Math.max(0, Number(base.balance) || 0, Number(local.balance) || 0);
  const sameDay = a.day && a.day === b.day;
  return {
    balance,
    state: {
      day: a.day || b.day || base.state.day,
      streak: Math.max(0, Number(a.streak) || 0, Number(b.streak) || 0),
      signedIn: !!(a.signedIn || b.signedIn),
      deliveriesToday: sameDay ? Math.max(0, Number(a.deliveriesToday) || 0, Number(b.deliveriesToday) || 0) : Math.max(0, Number(a.deliveriesToday) || 0),
      treasureWake,
    },
  };
}

export function sanitizeWake(body) {
  if (!body || typeof body !== 'object') return null;
  const balance = Math.max(0, Math.min(1_000_000, Number(body.balance) || 0));
  const s = body.state;
  if (!s || typeof s !== 'object') return null;
  const day = typeof s.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : defaultWake().state.day;
  const treasureWake = Array.isArray(s.treasureWake) ? [...new Set(s.treasureWake.filter((x) => typeof x === 'string'))].slice(0, 64) : [];
  return {
    balance,
    state: {
      day,
      streak: Math.max(0, Math.min(9999, Number(s.streak) || 0)),
      signedIn: !!s.signedIn,
      deliveriesToday: Math.max(0, Math.min(100, Number(s.deliveriesToday) || 0)),
      treasureWake,
    },
  };
}