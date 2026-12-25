import { issueToken, piMe, sessionSecret } from './_session.mjs';
import { mergeWake, readWake, writeWake } from './_wakeStore.mjs';

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  if (!sessionSecret()) {
    return Response.json({ error: 'Server not configured (set WAKE_SESSION_SECRET in Netlify)' }, { status: 503 });
  }
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const { accessToken, local, sandbox } = body || {};
  if (!accessToken || typeof accessToken !== 'string') return Response.json({ error: 'accessToken required' }, { status: 400 });

  const me = await piMe(accessToken, !!sandbox);
  if (!me) return Response.json({ error: 'Invalid Pi access token' }, { status: 401 });

  const stored = await readWake(me.uid);
  const wake = mergeWake(stored, local && typeof local === 'object' ? local : null);
  await writeWake(me.uid, wake);

  let token;
  try { token = issueToken({ piUid: me.uid, username: me.username }); } catch (e) {
    return Response.json({ error: e.message }, { status: 503 });
  }

  return Response.json({
    uid: me.uid,
    username: me.username,
    token,
    wake,
  });
};

export const config = { path: '/api/auth/verify', method: ['POST'] };