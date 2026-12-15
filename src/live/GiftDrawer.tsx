import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../theme';
import { GIFTS } from '../table/data';
import { Sheet, tap } from '../talk/LiveKit';
import { STORE } from '../lib/edition';
import { playGiftFx, type GiftFxKind } from '../gifts/GiftFx';

// Le tiroir des cadeaux du live (bouton 🎁 de la barre du bas).
// Les Zems ne sont pas encore en vente : on montre les cadeaux, sans rien envoyer ni faire semblant d'avoir un solde.

/** `first` : le cadeau déjà choisi dans la fiche d'une personne ; `onSend` : envoyer l'animation à tout le live */
export function GiftDrawer({ open, onClose, to, first, onSend }: { open: boolean; onClose: () => void; to: string; first?: string; onSend?: (fx: GiftFxKind) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Cadeaux" subtitle={`Pour ${to}`}>
      <View style={{ alignSelf: 'flex-start', marginBottom: 12 }}>
        <Balance />
      </View>
      <GiftPanel first={first} onSend={onSend && ((fx) => (onSend(fx), onClose()))} />
    </Sheet>
  );
}

/** Le solde de Zems */
export function Balance() {
  return (
    <View style={styles.balance}>
      <LinearGradient colors={goldGradient} style={styles.coin}>
        <Text style={styles.coinText}>Z</Text>
      </LinearGradient>
      <Text style={styles.balanceText}>0 Zem</Text>
    </View>
  );
}

/** La grille des cadeaux */
export function GiftPanel({ first, onSend }: { first?: string; onSend?: (fx: GiftFxKind) => void }) {
  const [sel, setSel] = useState(first ?? GIFTS[0].name);
  const [seen, setSeen] = useState(first);
  if (first !== seen) {
    setSeen(first);
    if (first) setSel(first);
  }
  const fx = GIFTS.find((g) => g.name === sel)?.fx;
  return (
    <>
      <View style={styles.grid}>
        {GIFTS.map((g) => {
          const on = g.name === sel;
          return (
            <Pressable key={g.name} onPress={() => (tap(), setSel(g.name))} style={[styles.gift, on && styles.giftOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${g.name}, ${g.cost} Zems`}>
              <Text style={{ fontSize: 34 }}>{g.emoji}</Text>
              <Text style={styles.name}>{g.name}</Text>
              <Text style={styles.cost}>{g.cost} Zems</Text>
            </Pressable>
          );
        })}
      </View>
      {fx && !STORE ? (
        // version de test seulement, rien n'est payé : dans un live, l'animation part chez tout le monde ;
        // ailleurs (fiche d'un joueur…), on la voit seulement chez soi
        <Pressable
          onPress={() => (tap(), onSend ? onSend(fx) : playGiftFx(fx))}
          style={styles.preview}
          accessibilityRole="button"
          accessibilityLabel={onSend ? `Envoyer le cadeau ${sel} à tout le live (test gratuit)` : `Voir l'animation du cadeau ${sel}`}
        >
          <Text style={styles.previewText}>{onSend ? `Envoyer ${sel} (test gratuit)` : "▶ Voir l'animation"}</Text>
        </Pressable>
      ) : (
        <View style={styles.soon} accessibilityRole="text">
          <Text style={styles.soonText}>Bientôt : tu pourras envoyer des cadeaux</Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  balance: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 32, paddingLeft: 6, paddingRight: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)' },
  coin: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  coinText: { color: '#1D1405', fontSize: 12, fontWeight: '900' },
  balanceText: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gift: { flexBasis: '30%', flexGrow: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 16, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: 'rgba(255,255,255,0.05)' },
  giftOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.14)' },
  name: { color: colors.text, fontSize: 13, fontWeight: '800', marginTop: 4 },
  cost: { color: colors.goldLight, fontSize: 11.5, fontWeight: '700', marginTop: 1 },
  soon: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 14, backgroundColor: 'rgba(255,255,255,0.08)' },
  soonText: { color: colors.textDim, fontSize: 14, fontWeight: '800' },
  preview: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 14, backgroundColor: colors.gold },
  previewText: { color: '#1D1405', fontSize: 15, fontWeight: '900' },
});
