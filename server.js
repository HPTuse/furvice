import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSessionUser } from './src/auth.js';
import { createDb } from './src/db.js';
import { prepareDemoCats } from './src/demoCats.js';
import { sendError, sendStaticFile } from './src/http.js';
import { registerAccountRoutes } from './src/routes/accounts.js';
import { registerAdminRoutes } from './src/routes/admin.js';
import { registerAuthRoutes } from './src/routes/auth.js';
import { registerBreedRoutes } from './src/routes/breeds.js';
import { registerCatRoutes } from './src/routes/cats.js';
import { registerFinanceRoutes } from './src/routes/finances.js';
import { registerLitterRoutes } from './src/routes/litters.js';
import { registerPlanningRoutes } from './src/routes/planning.js';
import { registerPregnancyRoutes } from './src/routes/pregnancies.js';
import { registerPublicRoutes } from './src/routes/public.js';
import { registerReminderRoutes } from './src/routes/reminders.js';
import { registerReservationRoutes } from './src/routes/reservations.js';
import { registerSettingRoutes } from './src/routes/settings.js';
import { registerWalletRoutes } from './src/routes/wallets.js';
import { seedDatabase } from './src/seed.js';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    const parts = pattern.split('/').filter(Boolean);
    this.routes.push({ method, parts, handler });
  }

  match(method, pathname) {
    const segs = pathname.split('/').filter(Boolean);
    for (const r of this.routes) {
      if (r.method !== method || r.parts.length !== segs.length) continue;
      const params = {};
      let ok = true;
      for (let i = 0; i < r.parts.length; i++) {
        if (r.parts[i].startsWith(':')) {
          params[r.parts[i].slice(1)] = decodeURIComponent(segs[i]);
        } else if (r.parts[i] !== segs[i]) {
          ok = false;
          break;
        }
      }
      if (ok) return { handler: r.handler, params };
    }
    return null;
  }
}

export function createAppServer({
  dbPath = path.join(ROOT_DIR, 'data', 'furvice.db'),
  uploadsDir = path.join(ROOT_DIR, 'uploads'),
  publicDir = path.join(ROOT_DIR, 'public'),
  logoPath = path.join(ROOT_DIR, 'logo.jpg')
} = {}) {
  const db = createDb(dbPath);
  seedDatabase(db);
  prepareDemoCats(db);

  const router = new Router();
  registerAuthRoutes(router);
  registerAccountRoutes(router);
  registerAdminRoutes(router);
  registerPublicRoutes(router);
  registerBreedRoutes(router);
  registerLitterRoutes(router);
  registerCatRoutes(router);
  registerPregnancyRoutes(router);
  registerReservationRoutes(router);
  registerFinanceRoutes(router);
  registerPlanningRoutes(router);
  registerWalletRoutes(router);
  registerReminderRoutes(router);
  registerSettingRoutes(router);

  const server = http.createServer(async (req, res) => {
    try {
      const rawUrl = req.url || '/';
      if (rawUrl.includes('..') || rawUrl.toLowerCase().includes('%2e%2e')) {
        return sendError(res, 403, 'Forbidden path.');
      }

      const parsed = new URL(rawUrl, 'http://localhost');
      const pathname = parsed.pathname;

      if (pathname.startsWith('/api/')) {
        const matched = router.match(req.method || 'GET', pathname);
        if (!matched) {
          return sendError(res, 404, 'API endpoint not found.');
        }
        const user = getSessionUser(db, req);
        await matched.handler({
          req,
          res,
          db,
          user,
          params: matched.params,
          query: parsed.searchParams,
          uploadsDir
        });
        return;
      }

      if (pathname === '/assets/logo.jpg') {
        const served = sendStaticFile(res, path.dirname(logoPath), path.basename(logoPath));
        if (!served) sendError(res, 404, 'Logo not found.');
        return;
      }

      if (pathname.startsWith('/uploads/')) {
        const rel = pathname.slice('/uploads/'.length);
        if (!rel || !sendStaticFile(res, uploadsDir, rel)) {
          sendError(res, 404, 'Uploaded file not found.');
        }
        return;
      }

      // Static public files
      if (pathname !== '/' && !pathname.endsWith('/')) {
        const rel = pathname.slice(1);
        if (sendStaticFile(res, publicDir, rel)) return;
      }

      // SPA fallback for client routes
      if (!sendStaticFile(res, publicDir, 'index.html')) {
        sendError(res, 404, 'Frontend index not found.');
      }
    } catch (err) {
      const status = err.status || 500;
      const message = status >= 500 ? 'Internal server error.' : err.message;
      if (status >= 500) {
        console.error('[Furvice Error]', err);
      }
      if (!res.headersSent) {
        sendError(res, status, message);
      }
    }
  });

  server.db = db;
  server.closeAll = () =>
    new Promise((resolve) => {
      server.close(() => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      });
    });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Furvice (Hannya Cattery) listening on http://${host}:${port}`);
    console.log('Demo Accounts:');
    console.log('  Co-Owner 1: hannah / hannya2026');
    console.log('  Co-Owner 2: claire / hannya2026');
    console.log('  Superuser:  admin  / admin2026');
  });
}
