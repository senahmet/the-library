import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { isbnValid } from '../shared/schema.ts';
import { applyChanges, ChangeError, COVERS_DIR, DATA_DIR, getSettings, loadLibrary, putSettings } from './db.ts';
import { authRoutes, listUsers, MAX_USERS, requireAuth } from './auth.ts';
import { lookupIsbn } from './isbn.ts';

const app = express();
app.disable('x-powered-by');
// behind a reverse proxy (Caddy, nginx, Traefik), set TRUST_PROXY so sign-in throttling sees real addresses and cookies get Secure
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? +process.env.TRUST_PROXY : process.env.TRUST_PROXY);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
// uploaded covers travel as data URLs inside book records, so a whole-library import can be large
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', (_req, res) => { res.json({ ok: true }); });

authRoutes(app);
app.use('/api', requireAuth);

app.get('/api/library', (_req, res) => { res.json(loadLibrary()); });

app.post('/api/changes', (req, res) => {
  try { applyChanges(req.body); res.json({ ok: true }); }
  catch (e) { if (e instanceof ChangeError) res.status(400).json({ error: e.message, code: 'invalid' }); else throw e; }
});

app.get('/api/settings', (_req, res) => { res.json({ settings: getSettings() }); });
app.put('/api/settings', (req, res) => {
  try { putSettings(req.body); res.json({ ok: true }); }
  catch (e) { if (e instanceof ChangeError) res.status(400).json({ error: e.message, code: 'invalid' }); else throw e; }
});

app.get('/api/isbn/:isbn', async (req, res) => {
  const isbn = isbnValid(req.params.isbn);
  if (!isbn) { res.status(400).json({ error: 'not a valid ISBN-10 or ISBN-13', code: 'invalid' }); return; }
  try { res.json(await lookupIsbn(isbn)); }
  catch (e: any) {
    console.warn(`ISBN lookup for ${isbn} failed:`, e.message);
    res.status(e.code === 'rate_limited' ? 429 : 502).json({ error: e.message, code: e.code === 'rate_limited' ? 'rate_limited' : 'upstream' });
  }
});

app.use('/api/covers', express.static(COVERS_DIR, { maxAge: '30d', immutable: true, fallthrough: false }));
app.use('/api', (_req, res) => { res.status(404).json({ error: 'not found' }); });

const dist = path.resolve(import.meta.dirname, '..', 'dist');
if (process.env.NODE_ENV === 'production') {
  if (!existsSync(dist)) console.warn('No dist/ folder: run "npm run build" first.');
  // hashed bundles never change; index.html must be re-checked so a new release is picked up
  app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '1y', immutable: true, fallthrough: false }));
  app.use(express.static(dist, { maxAge: '1d', setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
  app.get('/{*page}', (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(dist, 'index.html')); });
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.type === 'entity.too.large') { res.status(413).json({ error: 'request too large', code: 'too_large' }); return; }
  if (err.status && err.status < 500) { res.status(err.status).json({ error: err.message }); return; }
  console.error(err);
  res.status(500).json({ error: 'server error' });
});

const PORT = Number(process.env.PORT || 3001), HOST = process.env.HOST || '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`The Library API on http://${HOST}:${PORT}  (data in ${DATA_DIR})`);
  const n = listUsers().length;
  if (!n) console.warn(`No accounts yet: create up to ${MAX_USERS} with "library-passwd <name>" (in Docker) or "npm run passwd -- <name>".`);
});
