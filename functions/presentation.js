import { CHURCHTOOLS_ORIGIN, json, sameOrigin, session } from '../server/session.js';
import defaults from '../src/lib/profile.json' with { type: 'json' };

export async function onRequest({ request, env }) {
  const current = await session(request, env);
  if (!current) return json({}, 401);
  if (!['GET', 'PUT'].includes(request.method)) return json({}, 405);
  if (request.method === 'PUT' && !sameOrigin(request, env)) return json({}, 403);
  const identity = await fetch(CHURCHTOOLS_ORIGIN + '/api/whoami?only_allow_authenticated=true', {
    headers: { Authorization: 'Bearer ' + current.accessToken },
    redirect: 'manual',
  });
  if (identity.status >= 300 && identity.status < 400) return json({}, 502);
  if (!identity.ok) return json({}, identity.status);
  const id = (await identity.json()).data?.id;
  const canEdit =
    Number.isSafeInteger(id) &&
    (env.PRESENTATION_MAINTAINERS ?? '')
      .split(',')
      .map((s) => s.trim())
      .includes(String(id));
  if (!env.PRESENTATION_DB) return json({ error: 'D1-Bindung fehlt.' }, 503);
  if (request.method === 'GET') {
    const row = await env.PRESENTATION_DB.prepare(
      'SELECT revision, profile FROM presentation WHERE id=1',
    ).first();
    return json({ canEdit, revision: row?.revision ?? 0, profile: row ? JSON.parse(row.profile) : defaults });
  }
  if (!canEdit) return json({}, 403);
  const input = await request.json().catch(() => null);
  const p = input?.profile;
  if (
    !Number.isSafeInteger(input?.revision) ||
    input.revision < 0 ||
    !p ||
    typeof p.font !== 'string' ||
    !/^[\p{L}\d -]{1,80}$/u.test(p.font) ||
    !Number.isInteger(p.size) ||
    p.size < 8 ||
    p.size > 120 ||
    !Array.isArray(p.colors) ||
    p.colors.length !== 4 ||
    !p.colors.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ||
    typeof p.shadow !== 'boolean' ||
    typeof p.outline !== 'boolean' ||
    !['CT-Abend.jpg', 'CT-Wald.jpg'].includes(p.background)
  )
    return json({}, 400);
  const data = JSON.stringify(Object.fromEntries(Object.keys(defaults).map((k) => [k, p[k]])));
  const result =
    input.revision === 0
      ? await env.PRESENTATION_DB.prepare('INSERT OR IGNORE INTO presentation VALUES(1,1,?)').bind(data).run()
      : await env.PRESENTATION_DB.prepare(
          'UPDATE presentation SET revision=revision+1, profile=? WHERE id=1 AND revision=?',
        )
          .bind(data, input.revision)
          .run();
  return result.meta.changes
    ? json({ canEdit, revision: input.revision + 1, profile: JSON.parse(data) })
    : json({}, 409);
}
