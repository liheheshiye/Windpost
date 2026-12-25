import { verifyToken } from './_session.mjs';
import { readWake, sanitizeWake, writeWake } from './_wakeStore.mjs';

export default async (req) => {
  const auth = verifyToken(req.headers.get('Authorization'));
  if (!auth) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  if (req.method === 'GET') {
    const wake = (await readWake(auth.piUid)) || { balance: 0, state: { treasureWake: [] } };
    return Response.json({ wake, username: auth.username });
  }

  if (req.method === 'PUT') {
    let body;
    try { body = await req.json(); } catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }
    const wake = sanitizeWake(body);
    if (!wake) return Response.json({ error: 'Invalid wake payload' }, { status: 400 });
    await writeWake(auth.piUid, wake);
    return Response.json({ ok: true, wake });
  }

  return new Response('Method Not Allowed', { status: 405 });
};

export const config = { path: '/api/wake', method: ['GET', 'PUT'] };