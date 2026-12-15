import { useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Heart,
  House,
  Library as LibIcon,
  Search as SearchIcon,
  Settings as SettingsIcon,
  UserRound,
} from 'lucide-react';
import Home from './pages/Home';
import Search, { SearchBox } from './pages/Search';
import Explore, { BrowseMore, Mood } from './pages/Explore';
import Collection from './pages/Collection';
import Artist from './pages/Artist';
import Library, { HistoryPage, Liked, LocalPlaylistPage, YouTubeHistoryPage } from './pages/Library';
import Settings from './pages/Settings';
import { YouTubeEngine } from './components/YouTubeEngine';
import { NowPlaying, PlayerBar } from './components/Player';
import { AddToPlaylistDialog, ContextMenu, Dialogs, Toasts } from './components/Overlays';
import { Img } from './components/common';
import { useClock, usePlayer } from './store/player';
import { useLibrary } from './store/library';
import { useSettings } from './store/settings';
import { useAccount } from './store/account';
import { useYtAccount } from './store/ytaccount';
import { accentFor, useArtworkHue, useMediaQuery } from './hooks';
import { refreshGlass } from './glass';
import { hiRes } from './types';

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 24 24" aria-hidden>
      <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 6.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Z" fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

function Sidebar() {
  const playlists = useLibrary((s) => s.playlists);
  const user = useAccount((s) => s.user);
  const yt = useYtAccount((s) => s.profile);
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo />
        <span>Tunevera</span>
      </div>
      <nav className="side-nav" aria-label="Main">
        <NavLink to="/" end>
          <House size={18} /> <span>Home</span>
        </NavLink>
        <NavLink to="/explore">
          <Compass size={18} /> <span>Explore</span>
        </NavLink>
        <NavLink to="/library" end>
          <LibIcon size={18} /> <span>Library</span>
        </NavLink>
        <NavLink to="/library/liked">
          <Heart size={18} /> <span>Liked songs</span>
        </NavLink>
      </nav>
      <div className="side-label">Playlists</div>
      <div className="side-playlists">
        {playlists.map((p) => (
          <NavLink key={p.id} to={`/library/playlist/${p.id}`}>
            <Img src={p.tracks[0]?.thumbnail} />
            <span>{p.name}</span>
          </NavLink>
        ))}
        {!playlists.length && <p className="side-empty">Playlists you make show up here</p>}
      </div>
      <NavLink to="/settings" className="side-foot">
        {yt?.photo ? (
          <img className="side-avatar" src={yt.photo} alt="" referrerPolicy="no-referrer" />
        ) : user ? (
          <UserRound size={18} />
        ) : (
          <SettingsIcon size={18} />
        )}
        <span>{yt?.name || user?.username || 'Settings'}</span>
      </NavLink>
    </aside>
  );
}

function TabBar() {
  return (
    <nav className="tab-bar" aria-label="Main">
      <NavLink to="/" end>
        <House size={20} />
        <span>Home</span>
      </NavLink>
      <NavLink to="/search">
        <SearchIcon size={20} />
        <span>Search</span>
      </NavLink>
      <NavLink to="/explore">
        <Compass size={20} />
        <span>Explore</span>
      </NavLink>
      <NavLink to="/library">
        <LibIcon size={20} />
        <span>Library</span>
      </NavLink>
    </nav>
  );
}

function TopBar() {
  const nav = useNavigate();
  return (
    <header className="topbar">
      <div className="nav-arrows desktop-only">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back">
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn" onClick={() => nav(1)} aria-label="Forward">
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="brand mobile-only">
        <Logo />
        <span>Tunevera</span>
      </div>
      <div className="desktop-only topbar-search">
        <SearchBox />
      </div>
      <NavLink to="/settings" className="icon-btn topbar-settings mobile-only" aria-label="Settings">
        <SettingsIcon size={18} />
      </NavLink>
    </header>
  );
}

function ScrollToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }, [pathname, search]);
  return null;
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const p = usePlayer.getState();
      const time = useClock.getState().time;
      switch (e.key) {
        case ' ':
        case 'k':
          if (t.closest('button, a')) return;
          e.preventDefault();
          p.toggle();
          break;
        case 'ArrowRight':
          p.seek(time + (e.shiftKey ? 30 : 5));
          break;
        case 'ArrowLeft':
          p.seek(Math.max(0, time - (e.shiftKey ? 30 : 5)));
          break;
        case 'ArrowUp':
          e.preventDefault();
          p.setVolume(p.volume + 5);
          break;
        case 'ArrowDown':
          e.preventDefault();
          p.setVolume(p.volume - 5);
          break;
        case 'n':
          p.next();
          break;
        case 'p':
          p.prev();
          break;
        case 'm':
          p.toggleMute();
          break;
        case 's':
          p.toggleShuffle();
          break;
        case 'r':
          p.cycleRepeat();
          break;
        case 'l': {
          const c = p.current();
          if (c) useLibrary.getState().toggleLike(c);
          break;
        }
        case 'f':
          if (p.queue.length) p.setNowPlaying(!p.nowPlayingOpen);
          break;
        case '/': {
          e.preventDefault();
          document.querySelector<HTMLInputElement>('.search-box input')?.focus();
          break;
        }
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
}

/** Theme, glass and accent live on <html> so everything (portals included) picks them up */
function useAppearance(thumbnail?: string) {
  const { theme, glass, artworkColor } = useSettings();
  const prefersLight = useMediaQuery('(prefers-color-scheme: light)');
  const resolved = theme === 'system' ? (prefersLight ? 'light' : 'dark') : theme;
  const hue = useArtworkHue(artworkColor ? thumbnail : undefined);
  const accent = accentFor(hue, resolved);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0f0f10' : '#fafafa');
  }, [resolved]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('lg', glass);
    if (glass) refreshGlass();
    else root.classList.remove('lg-min');
  }, [glass]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accent);
  }, [accent]);

  return { glass };
}

function Shell() {
  const cur = usePlayer((s) => s.queue[s.index]);
  const { glass } = useAppearance(cur?.thumbnail);
  const [wall, setWall] = useState<string | undefined>();
  useShortcuts();
  useEffect(() => {
    void useAccount.getState().init();
    void useYtAccount.getState().init();
  }, []);
  // the glass wallpaper follows the artwork, swapped once the new image has loaded
  useEffect(() => {
    if (!glass || !cur) return setWall(undefined);
    const url = hiRes(cur.thumbnail, 120);
    const img = new Image();
    img.onload = () => setWall(url);
    img.src = url;
  }, [glass, cur?.thumbnail]);

  return (
    <div className={`app ${cur ? 'has-player' : ''}`}>
      {glass && <div className="wallpaper" style={wall ? { backgroundImage: `url("${wall}")` } : undefined} aria-hidden />}
      <Sidebar />
      <main className="main">
        <TopBar />
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<Search />} />
          <Route path="/explore" element={<Explore />} />
          <Route path="/mood/:id" element={<Mood />} />
          <Route path="/browse/:id" element={<BrowseMore />} />
          <Route path="/album/:id" element={<Collection kind="album" />} />
          <Route path="/playlist/:id" element={<Collection kind="playlist" />} />
          <Route path="/artist/:id" element={<Artist />} />
          <Route path="/library" element={<Library />} />
          <Route path="/library/liked" element={<Liked />} />
          <Route path="/library/history" element={<HistoryPage />} />
          <Route path="/library/youtube-history" element={<YouTubeHistoryPage />} />
          <Route path="/library/playlist/:id" element={<LocalPlaylistPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<div className="page muted">This page doesn't exist</div>} />
        </Routes>
      </main>
      <PlayerBar />
      <TabBar />
      <NowPlaying />
      <YouTubeEngine />
      <ContextMenu />
      <AddToPlaylistDialog />
      <Dialogs />
      <Toasts />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
