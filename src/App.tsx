import { useEffect, useRef, useState } from 'react';
import { ChurchToolsApi, isSngFile, newestFile, type ChurchToolsFile, type Song } from './api/churchtools';
import { consumeAuthError, getSession, login, logout, type AuthSession } from './api/auth';
import ConnectionPanel from './components/ConnectionPanel';
import SongEditor from './components/SongEditor';
import Library from './components/Library';
import type { Health } from './lib/useLibraryHealth';
import Schedules from './components/Schedules';
import SettingsPage from './components/SettingsPage';
import { decodeSongBeamer, serializeSongBeamer, type ParsedSongBeamer } from './lib/songbeamer';
import { backgrounds, defaults, imageFile, imageRef, settings, type Settings } from './lib/presentation';

type Editor = {
  doc: ParsedSongBeamer;
  file?: ChurchToolsFile;
  files: ChurchToolsFile[];
  lyrics: string;
  order: string[];
  bg: string;
  upload?: File;
};
const authError = consumeAuthError();
sessionStorage.removeItem('churchtools-login-token');

export default function App() {
  const [auth, setAuth] = useState<AuthSession>({ authenticated: false, configured: false });
  const [api] = useState(() => new ChurchToolsApi(() => setAuth((a) => ({ ...a, authenticated: false }))));
  const [healthCache] = useState(() => new Map<string, Health>());
  const [songs, list] = useState<Song[]>([]);
  const [songId, select] = useState<number>();
  const [query, filter] = useState('');
  const [route, show] = useState(location.hash || '#library');
  const [profile, update] = useState<Settings>();
  const [editor, set] = useState<Editor>();
  const [bgUrl, image] = useState('');
  const [busy, wait] = useState(false);
  const [revision, reload] = useState(0);
  const [error, report] = useState<string | null>(authError);
  const [message, notify] = useState('');
  const match = /^#editor\/(\d+)\/(\d+)$/.exec(route);
  const song = songs.find((s) => s.id === (match ? Number(match[1]) : songId));
  const arrangement = song?.arrangements?.find((a) => a.id === Number(match?.[2]));
  const dirty =
    !!editor &&
    (editor.lyrics !== editor.doc.lyricsText ||
      editor.order.join('\0') !== editor.doc.verseOrder.join('\0') ||
      editor.bg !== imageRef(editor.doc));
  const guarded = useRef(false);
  guarded.current = dirty || busy;
  useEffect(() => {
    function change() {
      if (guarded.current && (busy || !confirm('Nicht gespeicherte Änderungen verwerfen?'))) {
        history.replaceState(null, '', route);
        return;
      }
      set(undefined);
      if (location.hash === '#settings') update(undefined);
      notify('');
      report(null);
      show(location.hash || '#library');
    }
    function unload(e: BeforeUnloadEvent) {
      if (guarded.current) e.preventDefault();
    }
    window.addEventListener('hashchange', change);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('beforeunload', unload);
    };
  }, [route, busy]);
  useEffect(() => {
    void getSession()
      .then(setAuth)
      .catch((e) => report(String(e)));
  }, []);
  async function refresh() {
    list(await api.getSongs());
  }
  useEffect(() => {
    let active = true;
    if (auth.authenticated) {
      void api
        .getSongs()
        .then((v) => active && list(v))
        .catch((e) => active && report(String(e)));
    } else {
      healthCache.clear();
      list([]);
      set(undefined);
      update(undefined);
    }
    return () => {
      active = false;
    };
  }, [auth.authenticated, api]);
  useEffect(() => {
    if (!auth.authenticated || !(route === '#settings' || route.startsWith('#editor/'))) return;
    let active = true;
    void settings()
      .then((value) => {
        if (active) update(value);
      })
      .catch((e) => active && report(String(e)));
    return () => {
      active = false;
    };
  }, [route, auth.authenticated]);
  useEffect(() => {
    let active = true;
    set(undefined);
    if (arrangement && song) {
      const title = song.name.replace(/[\r\n]/g, ' ');
      void (async () => {
        const files = await api.getArrangementFiles(arrangement.id);
        const file = newestFile(files.filter(isSngFile));
        const bytes = file
          ? await api.downloadFile(file)
          : new TextEncoder().encode('#Title=' + title + '\r\n---\r\n').buffer;
        const doc = decodeSongBeamer(bytes);
        if (active)
          set({ doc, file, files, lyrics: doc.lyricsText, order: doc.verseOrder, bg: imageRef(doc) });
      })().catch((e) => active && report(String(e)));
    }
    return () => {
      active = false;
    };
  }, [arrangement?.id, revision, song?.name, api]);
  const bg = editor?.bg || profile?.profile.background || defaults.background;
  const files = editor?.files,
    upload = editor?.upload;
  useEffect(() => {
    let active = true;
    let url = '';
    image('');
    if (!files) return;
    if (backgrounds.includes(bg)) {
      image('/backgrounds/' + bg);
      return;
    }
    void (async () => {
      const blob = upload ?? new Blob([await api.downloadFile(imageFile(bg, files))]);
      if (active) {
        url = URL.createObjectURL(blob);
        image(url);
      }
    })().catch((e) => active && report(String(e)));
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [bg, files, upload, api]);
  async function run(action: () => Promise<void>) {
    wait(true);
    report(null);
    try {
      await action();
    } catch (e) {
      report(String(e));
    } finally {
      wait(false);
    }
  }
  async function save() {
    if (!editor || !arrangement) return;
    await run(async () => {
      const attachments = await api.getArrangementFiles(arrangement.id);
      const existing = attachments.filter(isSngFile);
      if (newestFile(existing)?.id !== editor.file?.id)
        throw new Error('Die Datei wurde geändert. Bitte neu laden.');
      if (editor.upload && !attachments.some((file) => file.name === editor.bg))
        await api.uploadArrangementFile(
          arrangement.id,
          editor.bg,
          new Uint8Array(await editor.upload.arrayBuffer()),
          editor.upload.type,
        );
      const bytes = serializeSongBeamer(editor.doc, editor.lyrics, editor.order, {
        BackgroundImage: editor.bg,
      });
      const uploaded = await api.uploadArrangementFile(
        arrangement.id,
        editor.file?.name.toLowerCase().endsWith('.sng') ? editor.file.name : 'Lied.sng',
        bytes,
      );
      const removed = await Promise.allSettled(
        existing.filter((f) => f.id !== uploaded.id).map((f) => api.deleteFile(f.id)),
      );
      const doc = decodeSongBeamer(bytes.buffer);
      set({ ...editor, doc, file: uploaded, lyrics: doc.lyricsText, order: doc.verseOrder });
      notify(
        removed.some((r) => r.status === 'rejected')
          ? 'Gespeichert. Frühere Datei konnte nicht entfernt werden.'
          : 'In ChurchTools gespeichert.',
      );
      await refresh();
      reload((n) => n + 1);
    });
  }
  const edit = (patch: Partial<Editor>) => set((prev) => prev && { ...prev, ...patch });
  async function choose(file?: File) {
    if (!file) return;
    await run(async () => {
      const bitmap = await createImageBitmap(file);

      // Store other browser-decodable formats as PNG for SongBeamer.
      let source = file;
      if (!['image/jpeg', 'image/png'].includes(file.type)) {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Bildkonvertierung fehlgeschlagen.'))),
            'image/png',
          ),
        );
        source = new File([blob], 'Bild.png', { type: 'image/png' });
      }
      bitmap.close();
      edit({
        bg: 'CT-' + crypto.randomUUID() + '.' + (source.type === 'image/png' ? 'png' : 'jpg'),
        upload: source,
      });
    });
  }
  const controls = editor && (
    <fieldset className="controls" disabled={busy}>
      <label>
        Liedhintergrund
        <select value={editor.bg} onChange={(e) => edit({ bg: e.target.value, upload: undefined })}>
          <option value="">Gemeindestandard</option>
          {backgrounds.map((b) => (
            <option key={b}>{b}</option>
          ))}
          {editor.bg && !backgrounds.includes(editor.bg) && <option>{editor.bg}</option>}
        </select>
      </label>
      <label>
        Eigenes Bild
        <input type="file" accept="image/*" onChange={(e) => choose(e.target.files?.[0])} />
      </label>
    </fieldset>
  );
  const connection = (<ConnectionPanel
          authenticated={auth.authenticated}
          configured={auth.configured}
          busy={busy}
          onLogin={() => run(login)}
          onLogout={() => {
            if (!dirty || confirm('Änderungen verwerfen und abmelden?'))
              void run(async () => {
                await logout();
                setAuth((a) => ({ ...a, authenticated: false }));
              });
          }}
        />);
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="wordmark"><i aria-hidden="true">♫</i><span>ChurchTools <b>Liededitor</b></span></div>
        {auth.authenticated && connection}
      </header>
      {error && (
        <div className="global-alert error-alert" role="alert">
          {error}
          <button onClick={() => report(null)}>Schließen</button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {auth.authenticated ? (
        <>
          <nav className="views" aria-label="Hauptnavigation">
            <a href="#library" aria-current={route === '#library' ? 'page' : undefined}>Liedbibliothek</a>
            <a href="#events" aria-current={route === '#events' ? 'page' : undefined}>Ablaufpläne</a>
            <a href="#settings" aria-current={route === '#settings' ? 'page' : undefined}>Gemeindeeinstellungen</a>
          </nav>
          {match ? (
            editor && song && arrangement ? (
              <fieldset className="editor-field" disabled={busy}>
                <SongEditor
                  song={song}
                  arrangement={arrangement}
                  file={editor.file}
                  document={editor.doc}
                  lyricsText={editor.lyrics}
                  verseOrder={editor.order}
                  profile={profile?.profile ?? defaults}
                  backgroundUrl={bgUrl}
                  backgroundControls={controls}
                  dirty={dirty}
                  saving={busy}
                  authenticated
                  onSave={save}
                  onReload={() => {
                    if (!dirty || confirm('Änderungen verwerfen?')) reload((n) => n + 1);
                  }}
                  onLyricsChange={(lyrics) => edit({ lyrics })}
                  onVerseOrderChange={(order) => edit({ order })}
                />
              </fieldset>
            ) : (
              <p>Arrangement wird geladen oder ist nicht verfügbar.</p>
            )
          ) : route === '#events' ? (
            <Schedules api={api} songs={songs} cache={healthCache} />
          ) : route === '#settings' ? (
            profile ? (
              <SettingsPage value={profile} saved={update} />
            ) : (
              <button onClick={() => run(async () => update(await settings()))}>Gemeindeprofil laden</button>
            )
          ) : (
            <Library
              cache={healthCache}
              api={api}
              songs={songs}
              song={song}
              query={query}
              filter={filter}
              select={select}
              refresh={refresh}
              open={(id) => {
                location.hash = 'editor/' + song?.id + '/' + id;
              }}
            />
          )}
        </>
      ) : (
        <main className="login-card"><div className="record" aria-hidden="true" />
          <section><h1>Liedbibliothek</h1>{connection}</section>
        </main>
      )}
    </div>
  );
}
