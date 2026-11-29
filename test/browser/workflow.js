import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
import defaults from '../../src/lib/profile.json' with { type: 'json' };

test('create, recover lyrics, edit, copy, assign and download a schedule', async (t) => {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  await vite.listen();
  t.after(() => vite.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const songs = [];
  const attachments = new Map();
  const contents = new Map();
  let nextId = 20;
  const profile = { profile: structuredClone(defaults), canEdit: true, revision: 0 };
  const event = { id: 7, name: 'Testfeier', startDate: '2027-01-03T10:00:00Z', eventFiles: [] };
  const agenda = { items: [{ id: 5, type: 'text', title: 'Eröffnung', startTimes: { 7: 'start' } }] };
  let imports = 0;
  let rejectImage = true;
  function attach(id, name, bytes) {
    const file = { id: nextId++, name, filename: 'storage', type: 'file' };
    file.fileUrl = 'https://nl.church.tools/files/' + file.id;
    contents.set(file.id, Buffer.from(bytes));
    attachments.get(id).push(file);
    return file;
  }
  await page.route('**/auth/session', (r) => r.fulfill({ json: { authenticated: true, configured: true } }));
  await page.route('**/presentation', (r) => {
    if (r.request().method() === 'PUT')
      Object.assign(profile, r.request().postDataJSON(), { revision: profile.revision + 1 });
    return r.fulfill({ json: profile });
  });
  await page.route('**/ct-proxy/**', async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      path = url.pathname.replace('/ct-proxy', '');
    if (path === '/api/files/song_arrangement/999') errors.push('Unselected arrangement was fetched');
    const reply = (data) => r.fulfill({ json: { data } });
    const id = Number(path.split('/').at(-1));
    if (path.startsWith('/files/')) return r.fulfill({ body: contents.get(id) });
    if (path === '/api/song/categories') return reply([{ id: 1, name: 'Test' }]);
    if (path === '/api/ccli/songs')
      return reply(
        url.searchParams.get('query') === 'Licht'
          ? [{ title: 'Licht', authors: ['Autor'], copyrights: [], songNumber: '123' }]
          : [],
      );
    if (path === '/api/songs' && req.method() === 'GET') return reply([...songs, {id:999,name:'Ungeöffnet', arrangements:[{id:999,name:'Band'}]}]);
    if (path === '/api/songs') {
      const body = req.postDataJSON();
      const s = {
        ...body,
        id: songs.length + 1,
        category: { name: 'Test' },
        arrangements: body.arrangements.map((a) => ({ ...a, id: nextId++, isDefault: true })),
      };
      songs.push(s);
      attachments.set(s.arrangements[0].id, []);
      return reply(s);
    }
    if (path.endsWith('/files/ccli')) {
      if (++imports === 1) return r.fulfill({ status: 503 });
      const a = songs[Number(path.split('/')[3]) - 1].arrangements[0];
      attach(a.id, 'Licht.sng', '#Title=Licht\r\n---\r\nVers 1\r\nEigener Testtext');
      return reply([]);
    }
    if (path.endsWith('/arrangements')) {
      const s = songs[Number(path.split('/')[3]) - 1];
      if (req.method() === 'GET') return reply(s.arrangements);
      const a = { ...req.postDataJSON(), id: nextId++, isDefault: false };
      s.arrangements.push(a);
      attachments.set(a.id, []);
      return reply(a);
    }
    if (path.includes('/arrangements/')) {
      const s = songs[0];
      if (req.method() === 'PUT') {
        const a = s.arrangements.find((a) => a.id === id);
        Object.assign(a, req.postDataJSON());
        return reply(a);
      }
      s.arrangements = s.arrangements.filter((a) => a.id !== id);
      return r.fulfill({ status: 204 });
    }
    if (path.startsWith('/api/files/song_arrangement/')) {
      if (req.method() === 'GET') return reply(attachments.get(id));
      const body = await new Response(req.postDataBuffer(), {
        headers: { 'Content-Type': req.headers()['content-type'] },
      }).formData();
      const file = body.get('files[]');
      if (rejectImage && file.type.startsWith('image/')) {
        rejectImage = false;
        return r.fulfill({ status: 503 });
      }
      return reply([attach(id, file.name, new Uint8Array(await file.arrayBuffer()))]);
    }
    if (path.startsWith('/api/files/') && req.method() === 'DELETE') {
      for (const [a, files] of attachments)
        attachments.set(
          a,
          files.filter((f) => f.id !== id),
        );
      return r.fulfill({ status: 204 });
    }
    if (path === '/api/events') return reply([event]);
    if (path === '/api/events/7') return reply(event);
    if (path === '/api/events/7/agenda') return reply(agenda);
    if (path.endsWith('/items/5')) {
      const a = songs[0].arrangements.find((a) => a.id === req.postDataJSON().arrangementId);
      Object.assign(agenda.items[0], { type: 'song', song: { arrangementId: a.id, title: songs[0].name } });
      return reply(agenda.items[0]);
    }
    errors.push(path);
    return r.fulfill({ status: 404 });
  });
  await page.goto(vite.resolvedUrls.local[0]);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  await button('Lied erstellen').click();
  await label('SongSelect durchsuchen').fill('Unbekannt');
  await button('Suchen').click();
  await page.getByText(/Keine Treffer/).waitFor();
  await label('SongSelect durchsuchen').fill('Licht');
  await button('Suchen').click();
  await button('Licht · Autor · 123').click();
  assert.equal(await label('Autor').inputValue(), 'Autor');
  await label('Standardarrangement').fill('Gemeinde');
  await button('Lied anlegen').click();
  await button('CCLI-Import wiederholen').click();
  await page.getByRole('button', { name: /Licht.*Bereit/ }).waitFor();
  assert.equal(songs.length, 1);
  assert.equal(imports, 2);
  await button('Folien bearbeiten').click();
  await label('Eigenes Bild').setInputFiles('public/backgrounds/CT-Wald.jpg');
  await button('In ChurchTools speichern').click();
  await page.getByRole('alert').filter({ hasText: '503' }).waitFor();
  const a = songs[0].arrangements[0];
  assert.deepEqual(
    attachments.get(a.id).map((f) => f.name),
    ['Licht.sng'],
  );
  await button('In ChurchTools speichern').click();
  await button('Gespeichert').waitFor();
  await page.getByRole('link', { name: 'Liedbibliothek' }).click();
  await label('Neues Arrangement').fill('Kopie');
  await label('Folien übernehmen').selectOption(String(a.id));
  await button('Arrangement anlegen').click();
  const copy = page.locator('.management-row').filter({ hasText: 'Kopie' });
  await copy.getByText('Kopie', { exact: true }).waitFor();
  const copied = songs[0].arrangements[1];
  assert.deepEqual(
    attachments
      .get(copied.id)
      .map((f) => f.name)
      .sort(),
    attachments
      .get(a.id)
      .map((f) => f.name)
      .sort(),
  );
  page.once('dialog', (d) => d.accept('Chor'));
  await copy.getByText('Umbenennen').click();
  await page.locator('.management-row strong').getByText('Chor', { exact: true }).waitFor();
  page.once('dialog', (d) => d.accept());
  await page.locator('.management-row').filter({ hasText: 'Gemeinde' }).getByText('Löschen').click();
  await page.getByRole('link', { name: 'Gemeindeeinstellungen' }).click();
  await label('Schriftart').fill('Verdana');
  await button('Für die Gemeinde speichern').click();
  await page.getByText('Gemeindeprofil gespeichert.').waitFor();
  await page.getByRole('link', { name: 'Ablaufpläne' }).click();
  await page.getByRole('button', { name: /Testfeier/ }).click();
  await label('Arrangement für Eröffnung').selectOption(String(copied.id));
  const pending = page.waitForEvent('download');
  await button('SongBeamer-ZIP herunterladen').click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), '2027-01-03 Testfeier.zip');
  const zip = unzipSync(await readFile(await download.path()));
  assert.match(strFromU8(zip['Schedule.col']), /Licht.sng/);
  const song = strFromU8(zip['Songs/Licht.sng']);
  assert.match(song, /#Font=Verdana/);
  const bg = song.match(/#BackgroundImage=([^\r\n]+)/)[1];
  assert.deepEqual(Buffer.from(zip['Backgrounds/' + bg]), await readFile('public/backgrounds/CT-Wald.jpg'));
  await page.getByRole('link', { name: 'Liedbibliothek' }).click();
  await button('Lied erstellen').click();
  await label('Liedtitel').fill('Manuell');
  await label('CCLI-Nummer').fill('124');
  await label('Standardarrangement').fill('Band');
  await button('Lied anlegen').click();
  await page.getByRole('button', { name: /Manuell.*Bereit/ }).waitFor();
  assert.equal(imports, 3);
  await label('Neues Arrangement').fill('Ohne Folien');
  await button('Arrangement anlegen').click();
  await page
    .locator('.management-row')
    .filter({ hasText: /Ohne Folien.*Defekt/ })
    .waitFor();
  assert.match(await page.locator('.management-row').last().innerText(), /Ohne Folien/);
  assert.deepEqual(errors, []);
});
