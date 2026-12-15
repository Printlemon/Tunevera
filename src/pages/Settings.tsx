import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Download, LogOut, RefreshCw, Upload } from 'lucide-react';
import { Switch } from '../components/Player';
import { useAccount } from '../store/account';
import { askConfirm, askText } from '../store/dialog';
import { useLibrary } from '../store/library';
import { usePlayer } from '../store/player';
import { crossfadeSupported, isIOS, LYRICS_PROVIDERS, useSettings, type Crossfade, type Theme } from '../store/settings';
import { toast } from '../store/toast';

export default function Settings() {
  return (
    <div className="page settings-page">
      <h1 className="page-title">Settings</h1>
      <AccountSection />
      <Appearance />
      <Playback />
      <Lyrics />
      <LibrarySection />
      <Shortcuts />
      <p className="muted small about">
        Tunevera is an independent player. Music, artwork and data come from YouTube Music, played through the official YouTube
        embedded player.
      </p>
    </div>
  );
}

function Group({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="group">
      <h2>{title}</h2>
      {note && <p className="group-note">{note}</p>}
      <div className="group-card">{children}</div>
    </section>
  );
}

function Row({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="row">
      <label className="row-text" htmlFor={htmlFor}>
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </label>
      <div className="row-ctl">{children}</div>
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'active' : ''} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ account

function AccountSection() {
  const { enabled, user, syncing, lastSync, syncError, logout, deleteAccount, syncNow } = useAccount();
  if (enabled === null) return null;
  if (!enabled)
    return (
      <Group title="Account">
        <div className="row block">
          <div className="row-text">
            <span>Accounts are off on this server</span>
            <small>
              Your library is saved in this browser. To turn accounts on, connect a free Upstash Redis database to the
              project in Vercel (Storage, then Upstash), then redeploy.
            </small>
          </div>
        </div>
      </Group>
    );
  if (!user) return <SignIn />;
  return (
    <Group title="Account">
      <Row
        label={user.username}
        hint={
          syncError
            ? `Sync failed: ${syncError}`
            : syncing
              ? 'Syncing'
              : lastSync
                ? `Library synced ${new Date(lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                : 'Library syncs across your devices'
        }
      >
        <button className="icon-btn" onClick={() => syncNow()} aria-label="Sync now" disabled={syncing}>
          <RefreshCw size={16} className={syncing ? 'spin' : ''} />
        </button>
        <button className="btn" onClick={() => logout()}>
          <LogOut size={16} /> Sign out
        </button>
      </Row>
      <div className="row">
        <button
          className="text-btn danger"
          onClick={async () => {
            const pw = await askText({ title: 'Delete account', label: 'Password', confirm: 'Delete' });
            if (!pw) return;
            try {
              await deleteAccount(pw);
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        >
          Delete account
        </button>
      </div>
    </Group>
  );
}

function SignIn() {
  const { login, signup } = useAccount();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await (mode === 'login' ? login : signup)(username.trim(), password);
      setPassword('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group title="Account" note="Sign in to keep your liked songs, playlists and history the same on every device. Optional.">
      <form className="signin" onSubmit={submit}>
        <Seg
          value={mode}
          label="Sign in or create account"
          options={[
            ['login', 'Sign in'],
            ['signup', 'Create account'],
          ]}
          onChange={(m) => (setMode(m), setError(''))}
        />
        <input
          className="field"
          autoComplete="username"
          placeholder="Username"
          aria-label="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <input
          className="field"
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder={mode === 'signup' ? 'Password, at least 8 characters' : 'Password'}
          aria-label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={mode === 'signup' ? 8 : undefined}
          required
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={busy || !username.trim() || !password}>
          {busy ? 'One moment' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
        {mode === 'signup' && (
          <p className="muted small">
            No email needed. There is no password reset, so keep your password somewhere safe. Your library on this device is
            added to the account.
          </p>
        )}
      </form>
    </Group>
  );
}

// ------------------------------------------------------------------ appearance

function Appearance() {
  const { theme, glass, artworkColor, set } = useSettings();
  return (
    <Group title="Appearance">
      <Row label="Theme">
        <Seg<Theme>
          value={theme}
          label="Theme"
          options={[
            ['dark', 'Dark'],
            ['light', 'Light'],
            ['system', 'Auto'],
          ]}
          onChange={(v) => set({ theme: v })}
        />
      </Row>
      <Row label="Liquid glass" hint="See-through menus, player and buttons that pick up the colours of the artwork">
        <Switch checked={glass} onChange={(v) => set({ glass: v })} label="Liquid glass" />
      </Row>
      <Row label="Colour from artwork" hint="Tint highlights with the colour of the song that's playing">
        <Switch checked={artworkColor} onChange={(v) => set({ artworkColor: v })} label="Colour from artwork" />
      </Row>
    </Group>
  );
}

// ------------------------------------------------------------------ playback

function Playback() {
  const { crossfade, crossfadeSec, background, set } = useSettings();
  const autoplay = usePlayer((s) => s.autoplay);
  const setAutoplay = usePlayer((s) => s.setAutoplay);
  const hint =
    crossfade === 'dj'
      ? 'Brings the next song in under the current one, plays both together, then lets the old one go'
      : crossfade === 'classic'
        ? 'Fades the current song out while the next one fades in'
        : 'Songs play one after another';
  return (
    <Group
      title="Playback"
      note={
        crossfadeSupported
          ? undefined
          : "iPhone and iPad don't let websites change volume, so crossfade isn't available on this device."
      }
    >
      <Row label="Crossfade" hint={hint}>
        <Seg<Crossfade>
          value={crossfadeSupported ? crossfade : 'off'}
          label="Crossfade"
          options={
            crossfadeSupported
              ? [
                  ['off', 'Off'],
                  ['classic', 'Crossfade'],
                  ['dj', 'DJ mix'],
                ]
              : [['off', 'Off']]
          }
          onChange={(v) => set({ crossfade: v, crossfadeSec: v === 'dj' && crossfadeSec < 8 ? 10 : crossfadeSec })}
        />
      </Row>
      {crossfadeSupported && crossfade !== 'off' && (
        <Row label="Length" htmlFor="xf-len" hint={<span className="num">{crossfadeSec} s</span>}>
          <input
            id="xf-len"
            className="slider"
            type="range"
            min={2}
            max={14}
            step={1}
            value={crossfadeSec}
            style={{ ['--pct' as any]: `${((crossfadeSec - 2) / 12) * 100}%` }}
            onChange={(e) => set({ crossfadeSec: +e.target.value })}
          />
        </Row>
      )}
      <Row
        label="Play in the background"
        hint={
          isIOS
            ? "Keeps going when you switch apps. iPhone and iPad stop YouTube's player when the screen locks; press play on the lock screen to carry on."
            : 'Keeps the music going when you lock the screen or switch apps'
        }
      >
        <Switch checked={background} onChange={(v) => set({ background: v })} label="Play in the background" />
      </Row>
      <Row label="Keep playing similar songs" hint="When the queue runs out">
        <Switch checked={autoplay} onChange={setAutoplay} label="Keep playing similar songs" />
      </Row>
    </Group>
  );
}

// ------------------------------------------------------------------ lyrics

function Lyrics() {
  const { lyricsProvider, set } = useSettings();
  return (
    <Group title="Lyrics" note="All sources are free and need no account. You can also switch source from the lyrics view.">
      <div className="choices" role="radiogroup" aria-label="Lyrics source">
        {LYRICS_PROVIDERS.map((p) => (
          <label key={p.id} className={`choice ${lyricsProvider === p.id ? 'on' : ''}`}>
            <input type="radio" name="lyrics" checked={lyricsProvider === p.id} onChange={() => set({ lyricsProvider: p.id })} />
            <span className="choice-text">
              <span>{p.name}</span>
              <small>{p.note}</small>
            </span>
          </label>
        ))}
      </div>
    </Group>
  );
}

// ------------------------------------------------------------------ library

function LibrarySection() {
  const { exportData, importData, clearHistory } = useLibrary();
  const historyCount = useLibrary((s) => s.history.length);
  const signedIn = useAccount((s) => !!s.user);
  const file = useRef<HTMLInputElement>(null);
  const download = () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tunevera-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <Group title="Library" note={signedIn ? undefined : 'Saved in this browser only. Sign in or export a backup to move it.'}>
      <Row label="Backup" hint="A file with your liked songs, playlists and history">
        <button className="btn" onClick={download}>
          <Download size={16} /> Export
        </button>
        <button className="btn" onClick={() => file.current?.click()}>
          <Upload size={16} /> Import
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              importData(await f.text());
              toast('Backup added to your library');
            } catch (err) {
              toast((err as Error).message);
            }
            e.target.value = '';
          }}
        />
      </Row>
      <Row label="Listening history" hint={`${historyCount} ${historyCount === 1 ? 'song' : 'songs'}`}>
        <button
          className="btn"
          disabled={!historyCount}
          onClick={async () => {
            if (await askConfirm({ title: 'Clear listening history?', confirm: 'Clear', danger: true })) clearHistory();
          }}
        >
          Clear
        </button>
      </Row>
    </Group>
  );
}

// ------------------------------------------------------------------ shortcuts

const KEYS: [string[], string][] = [
  [['Space'], 'Play or pause'],
  [['←', '→'], 'Back or forward 5 seconds'],
  [['↑', '↓'], 'Volume'],
  [['N'], 'Next song'],
  [['P'], 'Previous song'],
  [['L'], 'Like'],
  [['S'], 'Shuffle'],
  [['R'], 'Repeat'],
  [['M'], 'Mute'],
  [['F'], 'Now playing'],
  [['/'], 'Search'],
];

function Shortcuts() {
  return (
    <section className="group desktop-only">
      <h2>Keyboard shortcuts</h2>
      <div className="group-card keys">
        {KEYS.map(([k, label]) => (
          <div className="key-row" key={label}>
            <span>{label}</span>
            <span className="kbds">
              {k.map((x) => (
                <kbd key={x}>{x}</kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
