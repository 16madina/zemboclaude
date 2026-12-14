import { useEffect, useState } from 'react';
import { GIFTS } from '../lib/features';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { GiftGrid, Sheet, type Gift } from '../talk/LiveKit';
import { Avatar } from '../lib/profiles';
import { ThrowGrid } from './GameThrows';

// Fiche d'un joueur sur scène (Lettres d'Or, Mot d'Or, Défi des Champions) : on touche sa case pour
// lui lancer un objet (œuf, âne, couronne… comme à la Table), lui envoyer un cadeau, l'applaudir ou voir son profil.

const GOLD = '#F3D27A';

/** uid : une vraie personne (on peut ouvrir son vrai profil et l'ajouter en ami) */
export type SheetPlayer = { name: string; photo?: number | string; me?: boolean; uid?: string };

export function PlayerSheet({
  player,
  stats,
  about,
  gifts = [],
  onGifts,
  actions = true,
  onClose,
  onGift,
  onApplaud,
  onOpenProfile,
  onThrow,
}: {
  player: SheetPlayer | null;
  stats: string[];
  about?: string;
  gifts?: Gift[];
  /** ouvre le tiroir des cadeaux du live, pour ce joueur */
  onGifts?: () => void;
  /** false : seulement le profil (ex. entraînement) */
  actions?: boolean;
  onClose: () => void;
  onGift?: (g: Gift) => void;
  onApplaud: () => void;
  /** vrai profil d'une vraie personne (photo, bio, « Ajouter en ami ») */
  onOpenProfile?: (uid: string, name: string) => void;
  /** lancer un objet sur ce joueur (la fiche se ferme, puis l'objet part) */
  onThrow?: (kind: string) => void;
}) {
  const [view, setView] = useState<'menu' | 'gift' | 'profile'>('menu');
  useEffect(() => {
    if (player) setView(player.me || (!actions && !onThrow) ? 'profile' : 'menu');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, actions]);
  const name = player?.me ? 'Toi' : (player?.name ?? '');
  return (
    <Sheet
      open={!!player}
      onClose={onClose}
      dark
      title={view === 'gift' ? `Un cadeau pour ${name}` : name}
      subtitle={view === 'gift' ? 'Il s’affiche en direct pour tout le live' : player?.me ? 'Ton profil' : 'Joueur sur scène'}
    >
      {player && view === 'menu' && (
        <>
          <View style={styles.head}>
            <Face player={player} size={56} />
            <View style={{ flex: 1 }}>
              {stats.slice(0, 2).map((s) => (
                <Text key={s} style={styles.stat}>
                  {s}
                </Text>
              ))}
            </View>
          </View>
          {onThrow && (
            <ThrowGrid
              name={player.name}
              onThrow={(kind) => {
                onClose();
                // la fiche se ferme d'abord, puis l'objet vole (sinon il passe derrière la fiche)
                setTimeout(() => onThrow(kind), 380);
              }}
            />
          )}
          <View style={styles.row}>
            {GIFTS && actions && gifts.length > 0 ? (
              <Action icon="gift" label="Cadeau" onPress={() => setView('gift')} />
            ) : (
              onGifts && <Action icon="gift" label="Cadeau" onPress={() => (onClose(), onGifts())} />
            )}
            {actions && (
            <Action
              icon="hand-left"
              label="Applaudir"
              onPress={() => {
                onApplaud();
                onClose();
              }}
            />
            )}
            <Action
              icon="person-circle"
              label="Profil"
              onPress={() => {
                if (player.uid && onOpenProfile) {
                  onClose();
                  return onOpenProfile(player.uid, player.name);
                }
                setView('profile');
              }}
            />
          </View>
        </>
      )}
      {player && view === 'gift' && (
        <GiftGrid
          gifts={gifts}
          onPick={(g) => {
            onGift?.(g);
            onClose();
          }}
        />
      )}
      {player && view === 'profile' && (
        <View style={{ alignItems: 'center' }}>
          <Face player={player} size={96} />
          <Text style={styles.name}>{name}</Text>
          {!!about && <Text style={styles.about}>{about}</Text>}
          <View style={styles.statsBox}>
            {stats.map((s) => (
              <Text key={s} style={styles.statLine}>
                {s}
              </Text>
            ))}
          </View>
          {!player.me && (actions || onThrow) && (
            <Pressable onPress={() => setView('menu')} style={{ padding: 8 }}>
              <Text style={styles.back}>Retour</Text>
            </Pressable>
          )}
        </View>
      )}
    </Sheet>
  );
}

/** sa photo ; à défaut (vraie personne sans photo envoyée avec la partie), celle de son profil */
function Face({ player, size }: { player: SheetPlayer; size: number }) {
  const ring = size > 60 ? styles.big : styles.av;
  if (player.photo) return <Image source={player.photo} style={ring} />;
  return (
    <View style={[ring, { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }]}>
      <Avatar uid={player.uid} name={player.name} size={size - 4} />
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}>
      <View style={styles.actionIcon}>
        <Ionicons name={icon} size={24} color={GOLD} />
      </View>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  av: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: GOLD },
  stat: { color: '#fff', fontSize: 14, fontWeight: '800', marginVertical: 1 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  action: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.35)',
  },
  actionIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(243,210,122,0.12)' },
  actionText: { color: '#fff', fontSize: 13.5, fontWeight: '900', marginTop: 6 },
  big: { width: 96, height: 96, borderRadius: 48, borderWidth: 3, borderColor: GOLD },
  name: { color: GOLD, fontSize: 22, fontWeight: '900', marginTop: 8, fontFamily: 'Georgia' },
  about: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, marginTop: 4, textAlign: 'center' },
  statsBox: { alignSelf: 'stretch', marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', gap: 6 },
  statLine: { color: '#fff', fontSize: 14, fontWeight: '700' },
  back: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '800', marginTop: 4 },
});
