import { useState } from 'react';
import {
  isSngFile,
  newestFile,
  type Arrangement,
  type ChurchToolsApi,
  type Match,
  type Song,
  type SongCategory,
} from '../api/churchtools';
import { usable, decodeSongBeamer, serializeSongBeamer } from '../lib/songbeamer';
import { backgrounds, imageFile, imageRef, safeName } from '../lib/presentation';

import { useLibraryHealth, type Health } from '../lib/useLibraryHealth';
type Props = {
  api: ChurchToolsApi;
  songs: Song[];
  song?: Song;
  query: string;
  filter: (s: string) => void;
  select: (id: number) => void;
  refresh: () => Promise<void>;
  cache: Map<string, Health>;
  open: (id: number) => void;
};
export default function Library({ api, songs, song, query, filter, select, refresh, open, cache }: Props) {
  const { arrangementHealth, songHealth, sortedSongs, sortedArrangements } = useLibraryHealth(
    api,
    songs,
    cache,
    song,
  );
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  const [categories, cats] = useState<SongCategory[]>([]);
  const [matches, results] = useState<Match[]>([]);
  const [search, term] = useState('');
  const [create, form] = useState(false);
  const [draft, edit] = useState({ name: '', author: '', copyright: '', ccli: '' });
  const [arrName, name] = useState('');
  const [source, copy] = useState('');
  async function run(action: () => Promise<void>) {
    wait(true);
    report('');
    try {
      await action();
    } catch (e) {
      report(String(e));
    } finally {
      wait(false);
    }
  }
  async function addArrangement() {
    if (!song) return;
    const base = '/songs/' + song.id + '/arrangements';
    const files = source ? await api.getArrangementFiles(Number(source)) : [];
    const file = newestFile(files.filter(isSngFile));
    if (source && !file) throw new Error('Quelldatei fehlt.');
    const doc = file ? decodeSongBeamer(await api.downloadFile(file)) : undefined;
    if (doc && !usable(doc)) throw new Error('Das Quellarrangement enthält keine nutzbaren Folien.');
    const ref = doc && imageRef(doc);
    const bg = ref && !backgrounds.includes(ref) ? imageFile(ref, files) : undefined;
    const image = bg && new Uint8Array(await api.downloadFile(bg));
    const a = await api.data<Arrangement>(base, 'POST', { name: arrName.trim() });
    name('');
    copy('');
    try {
      if (doc && file) {
        const newName = bg ? safeName(bg.name) : ref || '';
        if (bg && image) {
          let mime = 'application/octet-stream';
          if (image[0] === 0xff && image[1] === 0xd8) mime = 'image/jpeg';
          if (image[0] === 0x89 && image[1] === 0x50) mime = 'image/png';
          await api.uploadArrangementFile(a.id, newName, image, mime);
        }
        await api.uploadArrangementFile(
          a.id,
          safeName(file.name.toLowerCase().endsWith('.sng') ? file.name : file.filename),
          serializeSongBeamer(doc, doc.lyricsText, doc.verseOrder, { BackgroundImage: newName }),
        );
      }
    } catch (e) {
      throw new Error('Arrangement angelegt. Kopieren fehlgeschlagen: ' + String(e));
    } finally {
      await refresh();
    }
  }
  const arranged = sortedArrangements(song);
  return (
    <main className="controls">
      <fieldset disabled={busy}>
        <header className="page-heading"><h1>Liedbibliothek</h1>
        <button
          onClick={() =>
            run(async () => {
              form(!create);
              if (!create) cats(await api.data('/song/categories'));
            })
          }
        >
          {create ? 'Formular schließen' : 'Lied erstellen'}
        </button>
        </header>
        {create && (
          <section className="panel">
            <h2>Neues Lied</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const found = await api.data<Match[]>('/ccli/songs?query=' + encodeURIComponent(search));
                  results(found);
                  if (!found.length) report('Keine Treffer. Lieddaten manuell eingeben.');
                });
              }}
            >
              <label>
                SongSelect durchsuchen
                <input required value={search} onChange={(e) => term(e.target.value)} />
              </label>
              <button>Suchen</button>
            </form>
            {matches.map((m) => (
              <button
                key={m.songNumber}
                onClick={() =>
                  edit({
                    name: m.title,
                    author: m.authors.join(', '),
                    copyright: m.copyrights.join(', '),
                    ccli: m.songNumber,
                  })
                }
              >
                {m.title} · {m.authors.join(', ')} · {m.songNumber}
              </button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                void run(async () => {
                  const s = await api.data<Song>('/songs', 'POST', {
                    ...draft,
                    categoryId: Number(data.get('category')),
                    arrangements: [{ name: data.get('arrangement') }],
                  });
                  form(false);
                  results([]);
                  edit({ name: '', author: '', copyright: '', ccli: '' });
                  select(s.id);
                  try {
                    if (draft.ccli.trim()) {
                      const a = (await api.getArrangements(s.id)).find((a) => a.isDefault);
                      if (!a) throw new Error('Standardarrangement fehlt.');
                      await api.lyrics(s.id, a.id);
                    }
                  } finally {
                    await refresh();
                  }
                });
              }}
            >
              {(['name', 'author', 'copyright', 'ccli'] as const).map((key, i) => (
                <label key={key}>
                  {['Liedtitel', 'Autor', 'Copyright', 'CCLI-Nummer'][i]}
                  <input
                    required={!i}
                    value={draft[key]}
                    onChange={(e) => edit({ ...draft, [key]: e.target.value })}
                  />
                </label>
              ))}
              <label>
                Kategorie
                <select required name="category">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameTranslated || c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Standardarrangement
                <input required name="arrangement" maxLength={50} />
              </label>
              <button>Lied anlegen</button>
            </form>
          </section>
        )}
        <div className={song ? "library-grid" : "library-grid browse"}>
          <section className="panel">
            <label>
              Lieder filtern
              <input value={query} onChange={(e) => filter(e.target.value)} />
            </label>
            <div className="list">
              {sortedSongs
                .filter((s) =>
                  [s.name, s.author, s.category?.name]
                    .join(' ')
                    .toLowerCase()
                    .includes(query.trim().toLowerCase()),
                )
                .map((s) => (
                  <button
                    key={s.id}
                    className={'list-row ' + (song?.id === s.id ? 'selected' : '')}
                    onClick={() => {
                      select(s.id);
                      copy('');
                      name('');
                    }}
                  >
                    {s.name}
                    <small className="health" data-health={songHealth(s)}>{songHealth(s)}</small>
                  </button>
                ))}
            </div>
          </section>
          {song && (
            <section className="panel">
              <h2>{song.name}</h2>
              {arranged.map((a) => (
                <div className="management-row" key={a.id}>
                  <div className="arrangement-heading"><strong>{a.name}</strong> {a.isDefault && <span>Standard</span>} <small className="health" data-health={arrangementHealth(a)}>{arrangementHealth(a)}</small></div>
                  <button className="primary" onClick={() => open(a.id)}>Folien bearbeiten</button>
                  <button
                    onClick={() =>
                      run(async () => {
                        const newName = prompt('Arrangement umbenennen', a.name)?.trim();
                        if (!newName) return;
                        const { key, tempo, beat, description, duration, sourceReference } = a;
                        await api.data('/songs/' + song.id + '/arrangements/' + a.id, 'PUT', {
                          name: newName,
                          key,
                          tempo,
                          beat,
                          description,
                          duration,
                          sourceId: a.sourceId ?? a.source?.id,
                          sourceReference,
                        });
                        await refresh();
                      })
                    }
                  >
                    Umbenennen
                  </button>
                  {a.isDefault && song.ccli && arrangementHealth(a) !== 'Bereit' && (
                    <button
                      onClick={() =>
                        run(async () => {
                          await api.lyrics(song.id, a.id);
                          await refresh();
                        })
                      }
                    >
                      CCLI-Import wiederholen
                    </button>
                  )}
                  <button
                    onClick={() =>
                      run(async () => {
                        if (
                          confirm(
                            '„' +
                              a.name +
                              '“ mit Dateien und Links löschen? ChurchTools ordnet betroffene Ablaufpositionen einem verbleibenden Arrangement zu.',
                          )
                        ) {
                          await api.data('/songs/' + song.id + '/arrangements/' + a.id, 'DELETE');
                          await refresh();
                        }
                      })
                    }
                  >
                    Löschen
                  </button>
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(addArrangement);
                }}
              >
                <label>
                  Neues Arrangement
                  <input required value={arrName} maxLength={50} onChange={(e) => name(e.target.value)} />
                </label>
                <label>
                  Folien übernehmen
                  <select
                    aria-label="Folien übernehmen"
                    value={source}
                    onChange={(e) => copy(e.target.value)}
                  >
                    <option value="">Leer beginnen</option>
                    {arranged
                      .filter((a) => arrangementHealth(a) === 'Bereit')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button>Arrangement anlegen</button>
              </form>
            </section>
          )}
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
