import defaults from './profile.json';
import { newestFile, type ChurchToolsFile } from '../api/churchtools';
import { type ParsedSongBeamer } from './songbeamer';

export { defaults };
export type Profile = typeof defaults;
export const backgrounds = ['CT-Abend.jpg', 'CT-Wald.jpg'];
export function imageRef(doc: ParsedSongBeamer) {
  return doc.metadata.find((m) => m.key.toLowerCase() === 'backgroundimage')?.value ?? '';
}
export function imageFile(ref: string, files: ChurchToolsFile[]) {
  const name = ref.split(/[\\/]/).pop()?.toLowerCase();
  const file = newestFile(files.filter((f) => [f.name, f.filename].some((n) => n.toLowerCase() === name)));
  if (!file) throw new Error(`Hintergrund fehlt: ${ref}`);
  return file;
}
export function safeName(name: string) {
  const leaf =
    name
      .split(/[\\/]/)
      .pop()!
      .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
      .replace(/[. ]+$/, '') || 'Datei';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(leaf) ? '_' + leaf : leaf;
}
export type Settings = { profile: Profile; revision: number; canEdit: boolean };
export async function settings(update?: Settings): Promise<Settings> {
  const response = await fetch(
    '/presentation',
    update
      ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(update) }
      : {},
  );
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? 'Einstellungen wurden zwischenzeitlich geändert. Bitte neu laden.'
        : 'Gemeindeeinstellungen konnten nicht geladen oder gespeichert werden.',
    );
  return response.json();
}
