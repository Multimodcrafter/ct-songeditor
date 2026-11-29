import { useEffect, useState } from 'react';
import {
  ApiError,
  type Agenda,
  type AgendaItem,
  type CTEvent,
  type ChurchToolsApi,
  type Song,
} from '../api/churchtools';
import { scheduleArchive, visibleItems } from '../lib/schedule';
import { safeName, settings } from '../lib/presentation';

import { useLibraryHealth, type Health } from '../lib/useLibraryHealth';
export default function Schedules({
  api,
  songs,
  cache,
}: {
  api: ChurchToolsApi;
  songs: Song[];
  cache: Map<string, Health>;
}) {
  const { sortedSongs, sortedArrangements, arrangementHealth } = useLibraryHealth(api, songs, cache);
  const [events, list] = useState<CTEvent[]>([]);
  const [event, select] = useState<CTEvent>();
  const [agenda, show] = useState<Agenda>();
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, wait] = useState(false);
  const [status, report] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    wait(true);
    report('');
    void (async () => {
      const result = await api.events(page);
      const valid: CTEvent[] = [];
      for (const e of result.events) {
        if (!active) return;
        try {
          await api.agenda(e.id);
          valid.push(e);
        } catch (err) {
          if (!(err instanceof ApiError && [403, 404].includes(err.status))) throw err;
        }
      }
      if (active) {
        list((old) =>
          [...new Map([...old, ...valid].map((e) => [e.id, e])).values()].sort((a, b) =>
            a.startDate.localeCompare(b.startDate),
          ),
        );
        setMore(result.more);
      }
    })()
      .catch((e) => active && report(String(e)))
      .finally(() => active && wait(false));
    return () => {
      active = false;
    };
  }, [api, page, attempt]);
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
  async function assign(item: AgendaItem, id: number) {
    if (!event) return;
    await run(async () => {
      try {
        await api.data(`/events/${event.id}/agenda/items/${item.id}`, 'PATCH', {
          ...(item.type === 'song' ? {} : { type: 'song' }),
          arrangementId: id || null,
        });
        show(await api.agenda(event.id));
      } catch (error) {
        throw new Error((item.title || item.id) + ': ' + String(error));
      }
    });
  }
  async function download() {
    if (!event) return;
    await run(async () => {
      const [latest, currentEvent] = await Promise.all([
        api.agenda(event.id),
        api.data<CTEvent>('/events/' + event.id),
      ]);
      show(latest);
      const blob = await scheduleArchive(api, currentEvent, latest, (await settings()).profile, report);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = safeName(currentEvent.startDate.slice(0, 10) + ' ' + currentEvent.name) + '.zip';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      report('Download gestartet.');
    });
  }
  return (
    <section className="panel controls">
      <h1>{event?.name || 'Kommende Veranstaltungen'}</h1>
      <p role="status">{status || (busy ? 'Wird geladen …' : '')}</p>
      {!event && (
        <>
          <ul>
            {events.map((e) => (
              <li key={e.id}>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      show(await api.agenda(e.id));
                      select(e);
                    })
                  }
                >
                  {e.name} · {new Date(e.startDate).toLocaleDateString('de-CH')}
                </button>
              </li>
            ))}
          </ul>
          {!busy && !events.length && <p>Keine verfügbaren Ablaufpläne.</p>}
          {status && (
            <button disabled={busy} onClick={() => retry((v) => v + 1)}>
              Erneut laden
            </button>
          )}
          {more && (
            <button disabled={busy} onClick={() => setPage(page + 1)}>
              Weitere Veranstaltungen
            </button>
          )}
        </>
      )}
      {event && agenda && (
        <>
          <button disabled={busy} onClick={() => select(undefined)}>
            Alle Veranstaltungen
          </button>
          <ol>
            {visibleItems(agenda, event.id).map((item) => (
              <li key={item.id}>
                {item.title || item.song?.title || 'Programmpunkt'}
                {item.type !== 'header' && (
                  <select
                    aria-label={'Arrangement für ' + (item.title || item.id)}
                    disabled={busy || agenda.isLocked}
                    value={item.song?.arrangementId ?? ''}
                    onChange={(e) => assign(item, Number(e.target.value))}
                  >
                    <option value="">Ohne Arrangement</option>
                    {sortedSongs.map((s) => (
                      <optgroup key={s.id} label={s.name}>
                        {sortedArrangements(s).map((a) => (
                          <option key={a.id} value={a.id}>
                            {s.name} · {a.name}
                            {arrangementHealth(a) === 'Defekt' ? ' · Defekt' : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ol>
          {agenda.isLocked && <p>Ablaufplan ist gesperrt.</p>}
          <button disabled={busy} onClick={download}>
            SongBeamer-ZIP herunterladen
          </button>
        </>
      )}
    </section>
  );
}
