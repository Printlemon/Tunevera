import { create } from 'zustand';
import { bumpAuthEpoch, ytApi, type YtProfile } from '../api';
import { toast } from './toast';

/*
 * Signed in with a YouTube Music account (the account's own cookie, see server/ytauth.ts).
 * While signed in, Home, search and radio come from that account, its playlists and
 * history show in the Library, and liking a song also likes it on YouTube Music.
 */

interface YtAccountState {
  /** null until the server has answered */
  signedIn: boolean | null;
  profile: YtProfile | null;
  init: () => Promise<void>;
  login: (cookie: string, authUser: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Mirrors a like in the app onto the YouTube Music account */
  rate: (id: string, liked: boolean) => void;
}

export const useYtAccount = create<YtAccountState>()((set, get) => ({
  signedIn: null,
  profile: null,

  init: async () => {
    try {
      const s = await ytApi.status();
      if (s.expired) {
        bumpAuthEpoch();
        toast('Your YouTube Music sign-in has expired. Sign in again in Settings.');
      }
      set({ signedIn: s.signedIn, profile: s.profile ?? get().profile });
    } catch {
      set({ signedIn: false });
    }
  },

  login: async (cookie, authUser) => {
    const s = await ytApi.login(cookie, authUser);
    bumpAuthEpoch();
    set({ signedIn: true, profile: s.profile ?? null });
    toast(`Signed in as ${s.profile?.name || 'your YouTube Music account'}`);
  },

  logout: async () => {
    await ytApi.logout().catch(() => undefined);
    bumpAuthEpoch();
    set({ signedIn: false, profile: null });
    toast('Signed out of YouTube Music');
  },

  rate: (id, liked) => {
    if (!get().signedIn) return;
    ytApi.rate(id, liked ? 'like' : 'none').catch(() => toast("Couldn't update the like on YouTube Music"));
  },
}));
