import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server.js';

/** Starts the app on a spare port with an in-memory demo database and a temporary uploads folder. */
export async function startApp(options = {}) {
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'furvice-test-uploads-'));
  const server = createAppServer({ dbPath: ':memory:', uploadsDir, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function api(method, urlPath, { body, cookie } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual'
    });
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // not JSON, keep the text
    }
    return { status: res.status, headers: res.headers, data };
  }

  async function login(username, password) {
    const res = await api('POST', '/api/auth/login', { body: { username, password } });
    assert.equal(res.status, 200, `Expected login 200 for ${username}`);
    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('HttpOnly'), 'Session cookie must be HttpOnly');
    return setCookie.split(';')[0];
  }

  return {
    server,
    baseUrl,
    api,
    login,
    async close() {
      await server.closeAll();
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
  };
}
