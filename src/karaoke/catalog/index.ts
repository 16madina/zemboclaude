import { useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDoc, collection, getDocs, query, serverTimestamp, where } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import type { KaraokeGenre } from '../types';
import { DEMO_ASSETS } from './demoAssets';
import { KaraFunProvider } from './KaraFunProvider';
import { MockKaraokeProvider } from './MockKaraokeProvider';
import { MusicCatalogService, deviceTerritory } from './MusicCatalogService';
import { StingrayProvider } from './StingrayProvider';
import { ZemboOriginalsProvider, type OriginalSong, type OriginalsSource } from './ZemboOriginalsProvider';

// Le catalogue de Zembo Karaoke tel qu'il tourne dans l'app :
// - Démonstration : allumé (pistes générées pour Zembo) ;
// - Zembo Originals : allumé, lit les chansons enregistrées par l'administration (collection karaokeOriginals) ;
// - KaraFun, Stingray : éteints, sans passerelle serveur, tant que les accès et les contrats ne sont pas là.

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Les chansons Zembo Originals actives, lues dans la base (liste vide si la collection n'est pas encore ouverte) */
const originalsFromBase: OriginalsSource = {
  async list() {
    try {
      const snap = await getDocs(query(collection(db, 'karaokeOriginals'), where('active', '==', true)));
      return snap.docs.flatMap((d): OriginalSong[] => {
        const o = d.data();
        const r = (o.rights ?? {}) as Record<string, unknown>;
        if (!text(o.title, 120) || !text(o.instrumentalUrl, 600)) return [];
        return [
          {
            id: d.id,
            title: text(o.title, 120),
            artist: text(o.artist, 120),
            genres: (Array.isArray(o.genres) ? o.genres : []) as KaraokeGenre[],
            language: text(o.language, 8) || 'fr',
            coverUrl: text(o.coverUrl, 600) || null,
            year: typeof o.year === 'number' ? o.year : undefined,
            durationMs: Number(o.durationMs) || 0,
            instrumentalUrl: text(o.instrumentalUrl, 600),
            guideVocalUrl: text(o.guideVocalUrl, 600) || null,
            lyricsLrc: text(o.lyricsLrc, 20000) || null,
            rights: {
              territories: Array.isArray(r.territories) ? (r.territories as string[]) : [],
              playback: r.playback === true,
              publicBroadcast: r.publicBroadcast === true,
              lyricsDisplay: r.lyricsDisplay === true,
              monetization: r.monetization === true,
              recording: r.recording === true,
              replay: r.replay === true,
              expiresAt: typeof r.expiresAt === 'number' ? r.expiresAt : null,
            },
            active: true,
          },
        ];
      });
    } catch {
      return [];
    }
  },
};

/** « Demander une chanson » : la demande part à l'équipe Zembo (collection karaokeSongRequests) */
async function sendSongRequest(r: { title: string; artist: string }) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Connecte-toi pour demander une chanson.');
  await addDoc(collection(db, 'karaokeSongRequests'), { uid, title: r.title, artist: r.artist, createdAt: serverTimestamp() });
}

export function createCatalog(userKey: string) {
  return new MusicCatalogService({
    providers: [new MockKaraokeProvider(DEMO_ASSETS), new ZemboOriginalsProvider(originalsFromBase), new KaraFunProvider(), new StingrayProvider()],
    territory: deviceTerritory(),
    store: AsyncStorage,
    userKey,
    onSongRequest: sendSongRequest,
  });
}

/** Le catalogue du membre connecté (ses favoris et ses dernières chansons lui sont propres) */
export function useKaraokeCatalog(uid: string | null | undefined) {
  return useMemo(() => createCatalog(uid || 'anon'), [uid]);
}
