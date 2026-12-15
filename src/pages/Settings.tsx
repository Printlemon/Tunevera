import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Download, LogOut, RefreshCw, Upload } from 'lucide-react';
import { Switch } from '../components/Player';
import { useAccount } from '../store/account';
import { useYtAccount } from '../store/ytaccount';
import { askConfirm, askText } from '../store/dialog';
import { useLibrary } from '../store/library';
import { usePlayer } from '../store/player';
import { crossfadeSupported, isIOS, LYRICS_PROVIDERS, useSettings, type Crossfade, type Theme } from '../store/settings';
import { toast } from '../store/toast';

export default function Settings() {
  return (
    <div className="page settings-page">
      <h1 className="page-title">Settings</h1>
      <YouTubeAccount />
      <Appearance />
      <Playback />
      <Lyrics />
      <AccountSection />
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

// ------------------------------------------------------------------ YouTube Music account

function YouTubeAccount() {
  const { signedIn, profile, logout } = useYtAccount();
  if (signedIn === null) return null;
  if (signedIn)
    return (
      <Group title="Account">
        <div className="row">
          <div className="yt-profile">
            {profile?.photo ? <img src={profile.photo} alt="" referrerPolicy="no-referrer" /> : <span className="yt-avatar" />}
            <div className="row-text">
              <span>{profile?.name || 'YouTube Music'}</span>
              <small>{profile?.handle ? `${profile.handle} · ` : ''}Home, radio, likes and your playlists come from this account</small>
            </div>
          </div>
          <div className="row-ctl">
            <button className="btn" onClick={() => logout()}>
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      </Group>
    );
  return <YouTubeSignIn />;
}

function YouTubeSignIn() {
  const login = useYtAccount((s) => s.login);
  const [cookie, setCookie] = useState('');
  const [authUser, setAuthUser] = useState('0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(cookie, authUser);
      setCookie('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group
      title="Account"
      note="Sign in with your YouTube Music account to get your own Home, your playlists, liked songs and history. Likes you add here are saved to YouTube Music too."
    >
      {!open ? (
        <div className="row">
          <div className="row-text">
            <span>YouTube Music</span>
            <small>Not signed in</small>
          </div>
          <div className="row-ctl">
            <button className="btn primary" onClick={() => setOpen(true)}>
              Sign in
            </button>
          </div>
        </div>
      ) : (
        <form className="signin yt-signin" onSubmit={submit}>
          <ol className="steps">
            <li>
              On a computer, open a <b>private window</b>, go to <span className="mono">music.youtube.com</span> and sign in.
            </li>
            <li>
              Open the developer tools (<kbd>F12</kbd>, or <kbd>⌥</kbd><kbd>⌘</kbd><kbd>I</kbd> on a Mac), choose <b>Network</b>,
              then click anything on the page.
            </li>
            <li>
              Click a request named <span className="mono">browse</span> or <span className="mono">next</span>. Under{' '}
              <b>Request headers</b>, copy the whole value of <span className="mono">cookie</span>.
            </li>
            <li>Paste it below, then close the private window without signing out.</li>
          </ol>
          <textarea
            className="field cookie-field"
            value={cookie}
            onChange={(e) => setCookie(e.target.value)}
            placeholder="Paste the cookie value"
            rows={4}
            spellCheck={false}
            autoComplete="off"
            aria-label="YouTube Music cookie"
          />
          <details className="more">
            <summary>More than one account or a brand account?</summary>
            <label className="inline-field">
              Account number
              <input
                className="field small"
                inputMode="numeric"
                value={authUser}
                onChange={(e) => setAuthUser(e.target.value.replace(/\D/g, '').slice(0, 2))}
                aria-describedby="authuser-hint"
              />
            </label>
            <small id="authuser-hint" className="muted">
              The number after <span className="mono">/u/</span> in the address when you switch accounts on YouTube. Usually 0.
            </small>
          </details>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button className="btn primary" type="submit" disabled={busy || cookie.trim().length < 20}>
              {busy ? 'Checking' : 'Sign in'}
            </button>
            <button className="text-btn" type="button" onClick={() => (setOpen(false), setError(''))}>
              Cancel
            </button>
          </div>
          <p className="muted small">
            This cookie works like a key to your Google account, so only use it on a Tunevera you deployed yourself. It stays
            in this browser where page scripts can't read it, and is passed to YouTube Music with each request. The server
            doesn't keep it. Signing out of that private window, or changing your password, ends this sign-in.
          </p>
        </form>
      )}
    </Group>
  );
}

// ------------------------------------------------------------------ account

function AccountSection() {
  const { enabled, user, syncing, lastSync, syncError, logout, deleteAccount, syncNow } = useAccount();
  if (enabled === null) return null;
  // Tunevera's own sync accounts only appear when the server has storage for them
  if (!enabled) return null;
  if (!user) return <SignIn />;
  return (
    <Group title="Tunevera sync">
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
    <Group
      title="Tunevera sync"
      note="Without YouTube: a Tunevera username keeps this app's own liked songs, playlists and history the same on every device."
    >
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
