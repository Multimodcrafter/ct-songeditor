import { useState } from 'react';
import { backgrounds, settings, type Settings } from '../lib/presentation';

export default function SettingsPage({ value, saved }: { value: Settings; saved: (s: Settings) => void }) {
  const [p, set] = useState(value.profile);
  const [busy, wait] = useState(false);
  const [message, report] = useState('');
  return (
    <form
      className="panel controls"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        try {
          saved(await settings({ ...value, profile: p }));
          report('Gemeindeprofil gespeichert.');
        } catch (e) {
          report(String(e));
        } finally {
          wait(false);
        }
      }}
    >
      <h1>Präsentationseinstellungen</h1>
      <fieldset disabled={!value.canEdit || busy}>
        <label>
          Schriftart
          <input
            value={p.font}
            required
            maxLength={80}
            onChange={(e) => set({ ...p, font: e.target.value })}
          />
        </label>
        <label>
          Schriftgröße
          <input
            type="number"
            min={8}
            max={120}
            required
            value={p.size}
            onChange={(e) => set({ ...p, size: e.target.valueAsNumber })}
          />
        </label>
        {p.colors.map((color, i) => (
          <label key={i}>
            Sprache {i + 1}
            <input
              type="color"
              value={color}
              onChange={(e) => set({ ...p, colors: p.colors.map((c, j) => (i === j ? e.target.value : c)) })}
            />
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            checked={p.shadow}
            onChange={(e) => set({ ...p, shadow: e.target.checked })}
          />{' '}
          Schatten
        </label>
        <label>
          <input
            type="checkbox"
            checked={p.outline}
            onChange={(e) => set({ ...p, outline: e.target.checked })}
          />{' '}
          Kontur
        </label>
        <label>
          Standardhintergrund
          <select value={p.background} onChange={(e) => set({ ...p, background: e.target.value })}>
            {backgrounds.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <button>Für die Gemeinde speichern</button>
      </fieldset>
      <p role="status">{message}</p>
    </form>
  );
}
