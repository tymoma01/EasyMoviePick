import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const API_ROUTES = new Set(['random', 'details', 'providers', 'search', 'suggestions', 'taste', 'profile', 'logout', 'account', 'watchlist']);

/**
 * Sert les fonctions api/*.js (format Vercel : export GET|PUT(Request) → Response)
 * directement depuis Vite, en dev comme en preview. En prod, Vercel s'en charge.
 */
function localApi() {
  const middleware = (server) => async (req, res, next) => {
    const m = req.url.match(/^\/api\/([a-z]+)(?:\?|$)/);
    if (!m) return next();
    if (!API_ROUTES.has(m[1])) {
      res.statusCode = 404;
      return res.end('Not found');
    }
    try {
      const mod = server.ssrLoadModule
        ? await server.ssrLoadModule(`/api/${m[1]}.js`)
        : await import(`./api/${m[1]}.js`);
      const handler = mod[req.method];
      if (!handler) {
        res.statusCode = 405;
        return res.end('Method not allowed');
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const r = await handler(
        new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, { method: req.method, headers: req.headers, body }),
      );
      res.statusCode = r.status;
      r.headers.forEach((v, k) => k !== 'set-cookie' && res.setHeader(k, v));
      const cookies = r.headers.getSetCookie();
      if (cookies.length) res.setHeader('set-cookie', cookies);
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      next(e);
    }
  };
  return {
    name: 'local-api',
    configureServer: (server) => void server.middlewares.use(middleware(server)),
    configurePreviewServer: (server) => void server.middlewares.use(middleware({})),
  };
}

export default defineConfig(({ mode }) => {
  // Rend TMDB_TOKEN, AUTH_SECRET… visibles des fonctions api/ (jamais du client :
  // Vite n'expose au navigateur que les variables préfixées VITE_).
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return { plugins: [react(), localApi()] };
});
