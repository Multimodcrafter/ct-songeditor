import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/presentation.js';
import { seal, SESSION_COOKIE } from '../server/session.js';

test('church profile is shared, maintainer-only and revision checked', async (t) => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations/0001_profile.sql', 'utf8'));
  t.after(() => db.close());
  const env = {
    SESSION_SECRET: 'an-example-secret-at-least-thirty-two-characters',
    PRESENTATION_MAINTAINERS: '123',
    PRESENTATION_DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return { first: () => stmt.get(), bind: (...args) => ({ run: () => ({ meta: stmt.run(...args) }) }) };
      },
    },
  };
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.redirect, 'manual');
    return Response.json({ data: { id: Number(options.headers.Authorization.split(' ')[1]) } });
  });
  async function call(person, body) {
    const token = await seal(
      { purpose: 'session', accessToken: String(person), expiresAt: Date.now() + 60000 },
      env,
    );
    return onRequest({
      env,
      request: new Request('https://example.com/presentation', {
        method: body ? 'PUT' : 'GET',
        headers: { Origin: 'https://example.com', Cookie: SESSION_COOKIE + '=' + token },
        body: JSON.stringify(body),
      }),
    });
  }
  const initial = await (await call(123)).json();
  assert.equal(initial.revision, 0);
  assert.equal((await call(7, initial)).status, 403);
  initial.profile.font = 'Verdana';
  assert.equal((await call(123, initial)).status, 200);
  assert.equal((await call(123, initial)).status, 409);
  const stored = await (await call(7)).json();
  assert.equal(stored.profile.font, 'Verdana');
  assert.equal(stored.canEdit, false);
  stored.profile.size = 0;
  assert.equal((await call(123, stored)).status, 400);
});
