import { useEffect, useState } from 'react';
import { isSngFile, newestFile, type Arrangement, type ChurchToolsApi, type Song } from '../api/churchtools';
import { decodeSongBeamer, usable } from './songbeamer';

export type Health = 'Defekt' | 'Bereit' | 'Unbekannt' | 'Wird geprüft';

export function useLibraryHealth(api: ChurchToolsApi, songs: Song[], cache: Map<string, Health>) {
  const [health, mark] = useState<Record<number, Health>>({});
  useEffect(() => {
    let active = true;
    const queue = songs.flatMap((s) => s.arrangements ?? []);
    async function worker() {
      while (active && queue.length) {
        const a = queue.shift()!;
        let status: Health = 'Unbekannt';
        try {
          const file = newestFile((await api.getArrangementFiles(a.id)).filter(isSngFile));
          if (!file) status = 'Defekt';
          else {
            const key = [a.id, file.id, file.meta?.modifiedDate].join('/');
            status =
              cache.get(key) ??
              (usable(decodeSongBeamer(await api.downloadFile(file))) ? 'Bereit' : 'Defekt');
            cache.set(key, status);
          }
        } catch {
          /* Access failures remain distinguishable from empty arrangements. */
        }
        if (active) mark((old) => ({ ...old, [a.id]: status }));
      }
    }
    mark({});
    void Promise.all(Array.from({ length: 4 }, worker));
    return () => {
      active = false;
    };
  }, [api, songs, cache]);
  const arrangementHealth = (a: Arrangement): Health => health[a.id] ?? 'Wird geprüft';
  function songHealth(s: Song): Health {
    const states = (s.arrangements ?? []).map(arrangementHealth);
    if (states.includes('Bereit')) return 'Bereit';
    if (states.includes('Wird geprüft')) return 'Wird geprüft';
    return states.includes('Unbekannt') ? 'Unbekannt' : 'Defekt';
  }

  const sortedSongs = [...songs].sort(
    (a, b) => Number(songHealth(a) === 'Defekt') - Number(songHealth(b) === 'Defekt'),
  );
  const sortedArrangements = (song?: Song) =>
    [...(song?.arrangements ?? [])].sort(
      (a, b) => Number(arrangementHealth(a) === 'Defekt') - Number(arrangementHealth(b) === 'Defekt'),
    );
  return { arrangementHealth, songHealth, sortedSongs, sortedArrangements };
}
