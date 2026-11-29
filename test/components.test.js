import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
before(async () => {
  vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });

async function render(name, props) {
  const component = await vite.ssrLoadModule(`/src/components/${name}.tsx`);
  return renderToStaticMarkup(createElement(component.default, props));
}

test('verse rows are dropdowns with distinct labels and visible missing references', async () => {
  const html = await render('VerseOrderEditor', { order: ['Refrain', 'Entfernt'], labels: ['Vers 1', 'Refrain', 'Refrain', ''], onChange() {} });
  assert.equal((html.match(/<select\b/g) ?? []).length, 2);
  assert.equal((html.match(/<option value="Refrain"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /<input|<datalist/);
  assert.match(html, /Entfernt \(fehlt\)/);
  assert.match(html, /Nach oben/);
  assert.match(html, /Vers hinzufügen/);
});

test('adding a verse is disabled when there are no labels', async () => {
  const html = await render('VerseOrderEditor', { order: [], labels: [], onChange() {} });
  assert.match(html, /<button[^>]*disabled=""[^>]*>\+ Vers hinzufügen/);
  assert.match(html, /Reihenfolge in der Datei/);
});

test('the rendered preview repeats complete groups with translated labels', async () => {
  const { parseSlides } = await vite.ssrLoadModule('/src/lib/songbeamer.ts');
  const html = await render('SlidePreview', {
    slides: parseSlides('Refrain\nErster Text\n---\nFortsetzung\n---\nRefrain\nDritter Text'),
    order: ['Refrain', 'Refrain'], langCount: 1,
  });
  assert.equal((html.match(/class="slide-card"/g) ?? []).length, 6);
  assert.equal((html.match(/Fortsetzung/g) ?? []).length, 2);
  assert.match(html, /Folie 6/);
});

test('connection panel exposes OAuth actions and no credential input', async () => {
  const props = { authenticated: false, configured: true, busy: false, onLogin() {}, onLogout() {} };
  const html = await render('ConnectionPanel', props);
  assert.match(html, /Mit ChurchTools anmelden/);
  assert.doesNotMatch(html, /<input/);
  assert.match(await render('ConnectionPanel', { ...props, authenticated: true }), /Abmelden/);
  assert.match(await render('ConnectionPanel', { ...props, configured: false }), /Die Anmeldung wird noch eingerichtet/);
});

test('schedule archive preserves visible positions, portable references and binary files', async () => {
  const { scheduleArchive } = await vite.ssrLoadModule('/src/lib/schedule.ts');
  const { defaults } = await vite.ssrLoadModule('/src/lib/presentation.ts');
  const { unzipSync, strFromU8 } = await import('fflate');
  const file = (id,name) => ({id,name,filename:name});
  const contents = new Map([
    [1,Buffer.from("#Title=Ä\r\n#BackgroundImage=Import\\scene.jpg\r\n---\r\nVers 1\r\nHallo")],
    [2,Buffer.from([255,0,129])], [3,Buffer.from([0,19,255])],
    [4,Buffer.from('#Title=B\n---\nWelt')], [5,Buffer.from([1,2])]
  ]);
  const api = {
    getArrangementFiles: async id=> id===11?[file(1,'../Ä.sng'),file(2,'scene.jpg')]:[file(4,'ä.sng')],
    downloadFile:async f=>Uint8Array.from(contents.get(f.id)).buffer,
    data:async path=>path.includes('/3/')?file(3,'aux.png'):file(5,'AUX.png')
  };
  const savedFetch=globalThis.fetch;
  globalThis.fetch=async()=>new Response(new Uint8Array([2]),{headers:{'content-type':'image/jpeg'}});
  const event={id:7,eventFiles:[{domainIdentifier:'3'},{domainIdentifier:'3'},{domainIdentifier:'5'}]};
  const item=(title,id,time='today')=>({title,type:'song',song:{arrangementId:id},startTimes:{7:time}});
  const agenda={items:[item("Ä's",11),item('Verborgen',0,null),item('Wiederholung',11),item('Ende',12)]};
  try {
    const zip=unzipSync(new Uint8Array(await (await scheduleArchive(api,event,agenda,defaults,()=>{})).arrayBuffer()));
    const col=strFromU8(zip['Schedule.col']);
    assert.doesNotMatch(col,/Verborgen|\.\.\\/);
    assert.match(col,/Wiederholung/);
    assert.equal((col.match(/FileName = /g) ?? []).length,5);
    assert.match(col,/#196/);
    assert.equal(Object.keys(zip).filter(k=>k.startsWith('Songs/')).length,2);
    assert.match(strFromU8(zip['Songs/Ä.sng']),/#BackgroundImage=scene.jpg/);
    assert.match(strFromU8(zip['Songs/2-ä.sng']),/#FontSize=30/);
    assert.deepEqual([...zip['Files/_aux.png']],[0,19,255]);
    assert.deepEqual([...zip['Backgrounds/scene.jpg']],[255,0,129]);
    assert.ok(zip['Files/2-_AUX.png']);
    assert.match(strFromU8(zip['BGImgProfiles.cfg']),/scene.jpg/);
    assert.match(strFromU8(zip['BGProfiles.cfg']),/Lang2Color = 16743805/);
    await assert.rejects(scheduleArchive({...api,getArrangementFiles:async()=>[]},event,agenda,defaults,()=>{}),/fehlt/);
  } finally {globalThis.fetch=savedFetch;}
});
