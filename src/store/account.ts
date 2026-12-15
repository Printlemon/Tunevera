import { create } from 'zustand';
import { accountApi } from '../api';
import { useLibrary, type LibraryData } from './library';
import { toast } from './toast';

/*
 * Optional account. Signed out, the library lives in this browser only (as before).
 * Signed in, the library is saved to the server and kept the same on every device:
 *  - signing in combines this device's library with the account's (nothing is lost);
 *  - after that, changes are uploaded a moment after they happen;
 *  - opening the app, or coming back to the tab, loads the account's copy if it is newer.
 */

interface AccountState {
  /** null until the server has answered */
  enabled: boolean | null;
  user: { username: string } | null;
  syncing: boolean;
  lastSync: number | null;
  syncError: string | null;
  init: () => Promise<void>;
  signup: (username: string, password: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  syncNow: () => Promise<void>;
}

const SYNCED: (keyof LibraryData)[] = ['liked', 'history', 'playlists', 'saved', 'searches'];
let applying = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let lastPull = 0;

export const useAccount = create<AccountState>()((set) => ({
  enabled: null,
  user: null,
  syncing: false,
  lastSync: null,
  syncError: null,

  init: async () => {
    try {
      const s = await accountApi.status();
      set({ enabled: s.enabled, user: s.user });
      if (s.user) await pull();
    } catch {
      set({ enabled: false });
    }
  },

  signup: async (username, password) => {
    const r = await accountApi.signup(username, password);
    set({ user: r.user });
    await pull(true);
    toast(`Signed in as ${r.user.username}`);
  },

  login: async (username, password) => {
    const r = await accountApi.login(username, password);
    set({ user: r.user });
    await pull(true);
    toast(`Signed in as ${r.user.username}`);
  },

  logout: async () => {
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
      await push();
    }
    await accountApi.logout().catch(() => {});
    set({ user: null, lastSync: null, syncError: null });
    toast('Signed out. Your library stays on this device');
  },

  deleteAccount: async (password) => {
    await accountApi.remove(password);
    set({ user: null, lastSync: null, syncError: null });
    toast('Account deleted');
  },

  syncNow: () => pull(),
}));

async function push() {
  const { user } = useAccount.getState();
  if (!user) return;
  const lib = useLibrary.getState();
  useAccount.setState({ syncing: true });
  try {
    await accountApi.push(lib.snapshot(), lib.updatedAt || Date.now());
    useAccount.setState({ lastSync: Date.now(), syncError: null });
  } catch (e) {
    useAccount.setState({ syncError: (e as Error).message });
  } finally {
    useAccount.setState({ syncing: false });
  }
}

/**
 * combine = true (just signed in): merge both copies and upload the result.
 * Otherwise the newer copy wins.
 */
async function pull(combine = false) {
  if (!useAccount.getState().user) return;
  lastPull = Date.now();
  useAccount.setState({ syncing: true });
  let upload = false;
  try {
    const remote = await accountApi.pull();
    const data = (remote.data || null) as Partial<LibraryData> | null;
    const lib = useLibrary.getState();
    applying = true;
    if (combine) {
      if (data) lib.merge(data);
      useLibrary.setState({ updatedAt: Date.now() });
      upload = true;
    } else if (data && remote.updatedAt > (lib.updatedAt || 0)) {
      lib.replace(data, remote.updatedAt);
      useAccount.setState({ lastSync: Date.now(), syncError: null });
    } else if (!data || (lib.updatedAt || 0) > remote.updatedAt) {
      upload = true;
    } else {
      useAccount.setState({ lastSync: Date.now(), syncError: null });
    }
  } catch (e) {
    useAccount.setState({ syncError: (e as Error).message });
  } finally {
    applying = false;
    useAccount.setState({ syncing: false });
  }
  if (upload) await push();
}

// Stamp the library whenever its synced parts change, and upload shortly after.
useLibrary.subscribe((s, prev) => {
  if (applying || !SYNCED.some((k) => s[k] !== prev[k])) return;
  if (s.updatedAt === prev.updatedAt) useLibrary.setState({ updatedAt: Date.now() });
  if (!useAccount.getState().user) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void push();
  }, 2000);
});

// Coming back to the tab: pick up changes made on another device.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && useAccount.getState().user && Date.now() - lastPull > 30_000) {
      void pull();
    }
  });
}
