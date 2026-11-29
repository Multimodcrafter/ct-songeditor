import { zipSync, strToU8 } from 'fflate';
import {
  isSngFile,
  newestFile,
  type Agenda,
  type ChurchToolsApi,
  type ChurchToolsFile,
  type CTEvent,
} from '../api/churchtools';
import { usable, decodeSongBeamer, serializeSongBeamer } from './songbeamer';
import { backgrounds, imageFile, imageRef, safeName, type Profile } from './presentation';

function quoted(value: string) {
  return "'" + value.replace(/'/g, "''").replace(/[^ -~]/g, (c) => "'#" + c.charCodeAt(0) + "'") + "'";
}
function collection(name: string, type: string, items: string[][]) {
  const rows = items.map((fields) =>
    ['    item', ...fields.map((f) => '      ' + f), '    end'].join('\r\n'),
  );
  return strToU8(
    `object ${name}: ${type}\r\n  items = <${rows.length ? '\r\n' + rows.join('\r\n') : ''}>\r\nend\r\n`,
  );
}
export function visibleItems(agenda: Agenda, eventId: number) {
  return agenda.items.filter((item) => item.startTimes[eventId] !== null);
}
export async function scheduleArchive(
  api: ChurchToolsApi,
  event: CTEvent,
  agenda: Agenda,
  profile: Profile,
  progress: (name: string) => void,
) {
  const files: Record<string, Uint8Array> = Object.create(null);
  const used = new Set<string>();
  const songs = new Map<number, string>();
  const images = new Map<string, string>();
  const entries: string[][] = [];
  function allocate(dir: string, requested: string) {
    const base = safeName(requested);
    let name = base;
    let i = 1;
    while (used.has((dir + name).toLowerCase())) name = ++i + '-' + base;
    used.add((dir + name).toLowerCase());
    return name;
  }
  async function image(ref: string, attachments: ChurchToolsFile[]) {
    const bundled = backgrounds.includes(ref);
    const source = bundled ? undefined : imageFile(ref, attachments);
    const key = source ? String(source.id) : ref;
    const existing = images.get(key);
    if (existing) return existing;
    let bytes: ArrayBuffer;
    if (source) bytes = await api.downloadFile(source);
    else {
      const response = await fetch('/backgrounds/' + encodeURIComponent(ref));
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/'))
        throw new Error('Hintergrund fehlt: ' + ref);
      bytes = await response.arrayBuffer();
    }
    const name = allocate('Backgrounds/', ref);
    files['Backgrounds/' + name] = new Uint8Array(bytes);
    images.set(key, name);
    return name;
  }
  await image(profile.background, []);
  for (const item of visibleItems(agenda, event.id)) {
    const title = item.title || item.song?.title || 'Programmpunkt';
    progress(title);
    const fields = ['Caption = ' + quoted(title), 'Props = []'];
    if (item.type === 'song') {
      const id = item.song?.arrangementId;
      if (!id) throw new Error('Arrangement fehlt: ' + title);
      let name = songs.get(id);
      if (!name) {
        const attachments = await api.getArrangementFiles(id);
        const file = newestFile(attachments.filter(isSngFile));
        if (!file) throw new Error('SongBeamer-Datei fehlt: ' + title);
        const doc = decodeSongBeamer(await api.downloadFile(file));
        if (!usable(doc)) throw new Error('Keine nutzbaren Folien: ' + title);
        const bg = await image(imageRef(doc) || profile.background, attachments);
        name = allocate('Songs/', file.name.toLowerCase().endsWith('.sng') ? file.name : file.filename);
        files['Songs/' + name] = serializeSongBeamer(doc, doc.lyricsText, doc.verseOrder, {
          Font: profile.font,
          FontSize: String(profile.size),
          BackgroundImage: bg,
        });
        songs.set(id, name);
      }
      fields.push('Color = clBlue', 'FileName = ' + quoted(name));
    }
    entries.push(fields);
  }
  for (const id of new Set(event.eventFiles.map((f) => f.domainIdentifier))) {
    const file = await api.data<ChurchToolsFile>('/files/' + encodeURIComponent(id) + '/meta');
    progress(file.name);
    const name = allocate('Files/', file.name);
    files['Files/' + name] = new Uint8Array(await api.downloadFile(file));
    entries.push([
      'Caption = ' + quoted(file.name),
      'Color = clGreen',
      'Props = []',
      'FileName = ' + quoted('imports://' + name),
    ]);
  }
  files['Schedule.col'] = collection('AblaufPlanItems', 'TAblaufPlanItems', entries);
  files['BGImgProfiles.cfg'] = collection(
    'BGImgProfilesCollection',
    'TBGImgProfilesCollection',
    [...images.values()].map((name) => ["Profile = '$$DEFAULT'", 'ImageRelFileName = ' + quoted(name)]),
  );
  files['BGSngProfiles.cfg'] = collection(
    'SngProfilesCollection',
    'TSngProfilesCollection',
    [...songs.values()].map((name) => ['SngRelFileName = ' + quoted(name)]),
  );
  const colors = profile.colors.map(
    (rgb, i) =>
      'Lang' + (i + 1) + 'Color = ' + parseInt(rgb.slice(5) + rgb.slice(3, 5) + rgb.slice(1, 3), 16),
  );
  files['BGProfiles.cfg'] = collection('BGProfilesCollection', 'TBGProfilesCollection', [
    [
      "ProfileName = '$$DEFAULT'",
      ...colors,
      'OutlineColor = clBlack',
      'ShadowColor = clBlack',
      'OutlineSet = True',
      'ShadowSet = True',
      'Outline = ' + (profile.outline ? 'True' : 'False'),
      'Shadow = ' + (profile.shadow ? 'True' : 'False'),
    ],
  ]);
  return new Blob([new Uint8Array(zipSync(files, { level: 0 })).buffer], { type: 'application/zip' });
}
