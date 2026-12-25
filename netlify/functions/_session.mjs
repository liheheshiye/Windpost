import crypto from 'node:crypto';
import { Netlify } from '@netlify/functions';

const DAY = 86400;

export function sessionSecret() {
  return Netlify.env.get('WAKE_SESSION_SECRET') || '';
}

export function issueToken({ piUid, username }, ttlSec = 14 * DAY) {
  const secret = sessionSecret();
  if (!secret) throw new Error('WAKE_SESSION_SECRET is not set');
  const payload = { piUid, username: username || null, exp: Math.floor(Date.now() / 1000) + ttlSec };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** @returns {{ piUid: string, username: string|null } | null} */
export function verifyToken(header) {
  const secret = sessionSecret();
  if (!secret || !header?.startsWith('Bearer ')) return null;
  const raw = header.slice(7).trim();
  const i = raw.lastIndexOf('.');
  if (i < 1) return null;
  const body = raw.slice(0, i);
  const sig = raw.slice(i + 1);
  const expect = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!payload?.piUid || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return { piUid: payload.piUid, username: payload.username ?? null };
}

export async function piMe(accessToken, sandbox) {
  const host = sandbox ? 'https://api.minepi.com' : 'https://api.minepi.com';
  const res = await fetch(`${host}/v2/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) return null;
  const me = await res.json();
  if (!me?.uid) return null;
  return { uid: me.uid, username: me.username ?? null };
}