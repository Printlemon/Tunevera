import { useEffect } from 'react';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Compass, Heart, Home as HomeIcon, Library as LibIcon, Search as SearchIcon } from 'lucide-react';
import Home from './pages/Home';
import Search, { SearchBox } from './pages/Search';
import Explore, { BrowseMore, Mood } from './pages/Explore';
import Collection from './pages/Collection';
import Artist from './pages/Artist';
import Library, { HistoryPage, Liked, LocalPlaylistPage } from './pages/Library';
import { YouTubeEngine } from './components/YouTubeEngine';
import { NowPlaying, PlayerBar } from './components/Player';
import { AddToPlaylistDialog, ContextMenu, Toasts } from './components/Overlays';
import { Img } from './components/common';
import { usePlayer } from './store/player';
import { useLibrary } from './store/library';
import { useUi } from './store/ui';
import { useDominantColor } from './hooks';

function Sidebar() {
  const playlists = useLibrary((s) => s.playlists);
  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/icon.svg" alt="" />
        <span>Tunevera</span>
      </div>
      <nav>
        <NavLink to="/" end>
          <HomeIcon size={20} /> Home
        </NavLink>
        <NavLink to="/explore">
          <Compass size={20} /> Explore
        </NavLink>
        <NavLink to="/library" end>
          <LibIcon size={20} /> Library
        </NavLink>
        <NavLink to="/library/liked">
          <Heart size={20} /> Liked songs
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
        {!playlists.length && <p className="muted small">Create playlists from your Library.</p>}
      </div>
    </aside>
  );
}

function BottomNav() {
  return (
    <nav className="bottom-nav">
      <NavLink to="/" end>
        <HomeIcon size={22} />
        <span>Home</span>
      </NavLink>
      <NavLink to="/search">
        <SearchIcon size={22} />
        <span>Search</span>
      </NavLink>
      <NavLink to="/explore">
        <Compass size={22} />
        <span>Explore</span>
      </NavLink>
      <NavLink to="/library">
        <LibIcon size={22} />
        <span>Library</span>
      </NavLink>
    </nav>
  );
}

function TopBar() {
  const nav = useNavigate();
  return (
    <header className="topbar desktop-only">
      <div className="nav-arrows">
        <button className="icon-btn round-btn" onClick={() => nav(-1)} aria-label="Back">
          <ChevronLeft size={20} />
        </button>
        <button className="icon-btn round-btn" onClick={() => nav(1)} aria-label="Forward">
          <ChevronRight size={20} />
        </button>
      </div>
      <SearchBox />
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
      if (t.closest('input, textarea, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const p = usePlayer.getState();
      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          p.toggle();
          break;
        case 'ArrowRight':
          p.seek(p.time + (e.shiftKey ? 30 : 5));
          break;
        case 'ArrowLeft':
          p.seek(Math.max(0, p.time - (e.shiftKey ? 30 : 5)));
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

function Shell() {
  const cur = usePlayer((s) => s.queue[s.index]);
  const dynamic = useUi((s) => s.dynamicColor);
  const accent = useDominantColor(dynamic ? cur?.thumbnail : undefined);
  useShortcuts();
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accent);
  }, [accent]);

  return (
    <div className={`app ${cur ? 'has-player' : ''}`}>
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
          <Route path="/library/playlist/:id" element={<LocalPlaylistPage />} />
          <Route path="*" element={<div className="page muted">Page not found.</div>} />
        </Routes>
        <footer className="foot muted small">
          Tunevera is an independent interface. Music, artwork and data are streamed from YouTube Music through the official
          YouTube embedded player.
        </footer>
      </main>
      <PlayerBar />
      <BottomNav />
      <NowPlaying />
      <YouTubeEngine />
      <ContextMenu />
      <AddToPlaylistDialog />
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
