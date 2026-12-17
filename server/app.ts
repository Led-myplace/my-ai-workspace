import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv } from './env';
import { requireAuth } from './auth';
import { auth } from './routes/auth';
import { profile } from './routes/profile';
import { data } from './routes/data';
import { ai } from './routes/ai';
import { documents } from './routes/documents';
import { research } from './routes/research';
import { analytics } from './routes/analytics';
import { account } from './routes/account';

export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', secureHeaders({ crossOriginResourcePolicy: 'same-origin', referrerPolicy: 'same-origin' }));
app.use('*', async (c, next) => {
  await next();
  c.header('cache-control', c.res.headers.get('cache-control') ?? 'no-store');
});

app.get('/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));
app.route('/auth', auth);

// Everything below requires a signed-in session (+ CSRF token for writes).
app.use('/me/*', requireAuth);
app.use('/data/*', requireAuth);
app.use('/ai/*', requireAuth);
app.use('/documents/*', requireAuth);
app.use('/documents', requireAuth);
app.use('/research/*', requireAuth);
app.use('/analytics/*', requireAuth);
app.use('/account/*', requireAuth);

app.route('/me', profile);
app.route('/data', data);
app.route('/ai', ai);
app.route('/documents', documents);
app.route('/research', research);
app.route('/analytics', analytics);
app.route('/account', account);

app.notFound((c) => c.json({ error: 'Not found', code: 'not_found' }, 404));
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error('Unhandled error', err);
  return c.json({ error: 'Something went wrong on the server. Please try again.', code: 'server_error' }, 500);
});
