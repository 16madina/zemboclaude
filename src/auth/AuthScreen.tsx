import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Linking,
  LayoutAnimation,
} from 'react-native';
import { Image } from 'expo-image';
import { Canvas, Group, Path } from '@shopify/react-native-skia';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { authError, normalizePseudo, useSession } from '../lib/session';
import { ageOf, birthHint, formatBirth, MIN_AGE, parseBirth } from '../lib/age';
import { AGE_LOCKED, TOO_YOUNG, ageLocked, rememberMinor } from '../lib/ageLock';
import { googleAvailable } from '../lib/google';
import { useAppleAvailable } from '../lib/apple';

// Écran Connexion / Inscription du compte Zembo (repris de zembolounge : login.tsx et signup.tsx)

const COUNTRIES = [
  { name: 'Canada', flag: '🇨🇦', dial: '+1' },
  { name: 'France', flag: '🇫🇷', dial: '+33' },
  { name: 'Sénégal', flag: '🇸🇳', dial: '+221' },
  { name: "Côte d'Ivoire", flag: '🇨🇮', dial: '+225' },
  { name: 'Cameroun', flag: '🇨🇲', dial: '+237' },
  { name: 'Mali', flag: '🇲🇱', dial: '+223' },
  { name: 'Guinée', flag: '🇬🇳', dial: '+224' },
  { name: 'Maroc', flag: '🇲🇦', dial: '+212' },
  { name: 'Belgique', flag: '🇧🇪', dial: '+32' },
  { name: 'Suisse', flag: '🇨🇭', dial: '+41' },
  { name: 'États-Unis', flag: '🇺🇸', dial: '+1' },
];

const tap = () => void Haptics.selectionAsync().catch(() => {});
const LOGO = require('../../assets/brand/zembo-logo.png');

/** Monté une seule fois dans l'app : s'ouvre quand une action demande un compte */
export function AuthGate() {
  const { authPrompt, closeAuth, user, profile } = useSession();
  // fermeture automatique dès que la connexion réussit (et que la fiche Zembo existe)
  useEffect(() => {
    if (authPrompt && user && profile) closeAuth(true);
  }, [authPrompt, user, profile, closeAuth]);
  return (
    <Modal visible={!!authPrompt} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => closeAuth(false)}>
      <SafeAreaProvider>{authPrompt && <AuthBody reason={authPrompt.reason} onClose={() => closeAuth(false)} />}</SafeAreaProvider>
    </Modal>
  );
}

function AuthBody({ onClose }: { reason: string; onClose: () => void }) {
  const s = useSession();
  // connecté avec Google pour la première fois : il reste à choisir un pseudo
  if (s.needsProfile) return <CompleteProfile onClose={onClose} />;
  return <LoginForm onClose={onClose} />;
}

function LoginForm({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const s = useSession();
  const [gBusy, setGBusy] = useState<'google' | 'apple' | null>(null);
  const appleOk = useAppleAvailable();
  const showGoogle = googleAvailable();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [pseudo, setPseudo] = useState('');
  const [birth, setBirth] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  // Apple et Google d'abord ; le formulaire email ne s'ouvre que si on le choisit
  const [emailOpen, setEmailOpen] = useState(false);
  const hasSocial = appleOk || showGoogle;
  const formOpen = emailOpen || !hasSocial;

  const switchMode = (m: 'login' | 'signup') => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setMode(m);
    setEmailOpen(false);
    setError(null);
    setInfo(null);
  };

  const openEmail = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setEmailOpen(true);
    setError(null);
  };

  const submit = async () => {
    setError(null);
    setInfo(null);
    if (mode === 'login') {
      if (!email.trim() || !password) return setError('Renseigne ton email et ton mot de passe.');
    } else {
      if (!prenom.trim() || !nom.trim() || !pseudo.trim() || !email.trim()) return setError('Remplis ton nom, prénom, pseudo et email.');
      if (normalizePseudo(pseudo).length < 3) return setError('Ton pseudo doit avoir au moins 3 caractères.');
      if (!parseBirth(birth)) return setError('Indique ta date de naissance (JJ/MM/AAAA).');
      if (await tooYoung(birth, setError)) return;
      if (password.length < 6) return setError('Le mot de passe doit contenir au moins 6 caractères.');
      if (!agree) return setError(MUST_AGREE);
    }
    tap();
    setBusy(true);
    try {
      if (mode === 'login') await s.signIn(email, password);
      else
        await s.signUp({
          nom,
          prenom,
          pseudo,
          email,
          pays: country.name,
          telephone: phone.trim() ? `${country.dial} ${phone.trim()}` : '',
          naissance: parseBirth(birth) ?? '',
          password,
        });
      // l'écran se ferme tout seul quand la session est ouverte
    } catch (e) {
      setError(authError(e));
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    setError(null);
    if (!email.trim()) return setError('Écris ton email, puis touche « Mot de passe oublié ? ».');
    try {
      await s.resetPassword(email);
      setInfo(`Un email pour choisir un nouveau mot de passe a été envoyé à ${email.trim()}.`);
    } catch (e) {
      setError(authError(e));
    }
  };

  const pseudoOk = normalizePseudo(pseudo).length > 2;

  // Google ou Apple : déjà inscrit, l'écran se ferme ; nouveau, on passe au choix du pseudo
  const social = async (which: 'google' | 'apple') => {
    setError(null);
    setInfo(null);
    tap();
    setGBusy(which);
    try {
      await (which === 'google' ? s.signInGoogle() : s.signInApple());
    } catch (e) {
      setError(authError(e));
    } finally {
      setGBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <LinearGradient colors={['rgba(120,86,24,0.35)', 'transparent']} style={styles.halo} />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 30,
          paddingHorizontal: 22,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Pressable onPress={onClose} hitSlop={12} style={styles.close}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>

        <Image source={LOGO} style={styles.logo} contentFit="contain" accessibilityLabel="Zembo" />
        <Text style={styles.title}>{mode === 'login' ? 'Bon retour sur Zembo' : 'Crée ton compte Zembo'}</Text>
        <Text style={styles.sub}>
          {mode === 'login' ? 'Retrouve tes lives, tes tables, tes jeux et tes messages.' : 'Rejoins la communauté en quelques secondes.'}
        </Text>

        {/* Connexion / Inscription */}
        <View style={styles.seg}>
          {(
            [
              ['login', 'Connexion'],
              ['signup', 'Inscription'],
            ] as const
          ).map(([m, l]) => (
            <Pressable key={m} onPress={() => switchMode(m)} style={{ flex: 1 }}>
              {mode === m ? (
                <LinearGradient colors={goldGradient} style={styles.segItem}>
                  <Text style={styles.segOn}>{l}</Text>
                </LinearGradient>
              ) : (
                <View style={styles.segItem}>
                  <Text style={styles.segOff}>{l}</Text>
                </View>
              )}
            </Pressable>
          ))}
        </View>

        {/* Apple et Google en premier (connexion comme inscription) */}
        {hasSocial && (
          <View style={styles.socialRow}>
            {appleOk && (
              <Pressable onPress={() => social('apple')} disabled={!!gBusy || busy} style={({ pressed }) => [styles.social, pressed && { opacity: 0.85 }]}>
                {gBusy === 'apple' ? <ActivityIndicator color="#000" /> : <AppleLogo size={20} />}
                <Text style={styles.socialText}>Apple</Text>
              </Pressable>
            )}
            {showGoogle && (
              <Pressable onPress={() => social('google')} disabled={!!gBusy || busy} style={({ pressed }) => [styles.social, pressed && { opacity: 0.85 }]}>
                {gBusy === 'google' ? <ActivityIndicator color="#1F1F1F" /> : <GoogleLogo size={19} />}
                <Text style={styles.socialText}>Google</Text>
              </Pressable>
            )}
          </View>
        )}

        {hasSocial && (
          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>ou</Text>
            <View style={styles.orLine} />
          </View>
        )}

        {!formOpen && (
          <>
            <Pressable onPress={openEmail} style={({ pressed }) => [styles.emailBtn, pressed && { opacity: 0.8 }]}>
              <Ionicons name="mail-outline" size={19} color={colors.goldLight} />
              <Text style={styles.emailBtnText}>Continuer avec l’email</Text>
            </Pressable>
            {error && (
              <View style={styles.error}>
                <Ionicons name="alert-circle" size={16} color="#F07167" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
            {info && (
              <View style={[styles.error, styles.info]}>
                <Ionicons name="mail" size={16} color="#58D68D" />
                <Text style={[styles.errorText, { color: '#9BE7B8' }]}>{info}</Text>
              </View>
            )}
          </>
        )}

        {/* le formulaire email se déroule quand on le choisit */}
        {formOpen && (
          <>
            {mode === 'signup' && (
              <>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Field
                    style={{ flex: 1 }}
                    label="Prénom"
                    icon="person-outline"
                    value={prenom}
                    onChange={setPrenom}
                    placeholder="Deena"
                    autoComplete="given-name"
                  />
                  <Field style={{ flex: 1 }} label="Nom" icon="person-outline" value={nom} onChange={setNom} placeholder="Diallo" autoComplete="family-name" />
                </View>
                <Field
                  label="Pseudo"
                  icon="at"
                  value={pseudo}
                  onChange={(v) => setPseudo(normalizePseudo(v))}
                  placeholder="deena"
                  noCaps
                  hint={pseudo ? (pseudoOk ? '✓ Ton identifiant public sur Zembo' : 'Au moins 3 caractères') : undefined}
                  hintOk={pseudoOk}
                />
                <Field
                  label="Date de naissance"
                  icon="calendar-outline"
                  value={birth}
                  onChange={(v) => setBirth(formatBirth(v))}
                  placeholder="JJ/MM/AAAA"
                  keyboard="number-pad"
                  hint={birthHint(birth)?.text ?? 'Zembo est réservé aux 18 ans et plus'}
                  hintOk={birthHint(birth)?.ok}
                />
              </>
            )}

            <Field
              label="Email"
              icon="mail-outline"
              value={email}
              onChange={setEmail}
              placeholder="deena@email.com"
              keyboard="email-address"
              noCaps
              autoComplete="email"
            />

            {mode === 'signup' && (
              <>
                <Text style={styles.label}>PAYS</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {COUNTRIES.map((c) => {
                    const on = c.name === country.name;
                    return (
                      <Pressable
                        key={c.name + c.dial}
                        onPress={() => {
                          tap();
                          setCountry(c);
                        }}
                        style={[styles.country, on && styles.countryOn]}
                      >
                        <Text style={{ fontSize: 16 }}>{c.flag}</Text>
                        <Text style={[styles.countryText, on && { color: colors.gold }]}>{c.name}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <Field
                  label="Téléphone (facultatif)"
                  icon="call-outline"
                  prefix={country.dial}
                  value={phone}
                  onChange={setPhone}
                  placeholder="(514) 123-4567"
                  keyboard="phone-pad"
                  autoComplete="tel"
                />
              </>
            )}

            <Field
              label="Mot de passe"
              icon="lock-closed-outline"
              value={password}
              onChange={setPassword}
              placeholder="••••••••"
              secure={!show}
              noCaps
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              right={
                <Pressable onPress={() => setShow((v) => !v)} hitSlop={10}>
                  <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={19} color={colors.textDim} />
                </Pressable>
              }
              hint={mode === 'signup' ? '6 caractères minimum' : undefined}
            />

            {mode === 'login' && (
              <Pressable onPress={forgot} style={{ alignSelf: 'flex-end', marginTop: 8 }} hitSlop={8}>
                <Text style={styles.forgot}>Mot de passe oublié ?</Text>
              </Pressable>
            )}

            {mode === 'signup' && <Agree value={agree} onChange={setAgree} />}

            {error && (
              <View style={styles.error}>
                <Ionicons name="alert-circle" size={16} color="#F07167" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
            {info && (
              <View style={[styles.error, styles.info]}>
                <Ionicons name="mail" size={16} color="#58D68D" />
                <Text style={[styles.errorText, { color: '#9BE7B8' }]}>{info}</Text>
              </View>
            )}

            <Pressable onPress={submit} disabled={busy} style={({ pressed }) => [{ marginTop: 20, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
              <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                {busy ? (
                  <ActivityIndicator color="#1D1405" />
                ) : (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Text style={styles.ctaText}>{mode === 'login' ? 'Se connecter' : 'Créer mon compte'}</Text>
                    <Ionicons name="arrow-forward" size={19} color="#1D1405" />
                  </View>
                )}
              </LinearGradient>
            </Pressable>
          </>
        )}

        <Pressable onPress={() => switchMode(mode === 'login' ? 'signup' : 'login')} style={{ alignSelf: 'center', marginTop: 18 }} hitSlop={8}>
          <Text style={styles.switch}>
            {mode === 'login' ? 'Pas encore de compte ? ' : 'Déjà un compte ? '}
            <Text style={{ color: colors.gold, fontWeight: '900' }}>{mode === 'login' ? "S'inscrire" : 'Se connecter'}</Text>
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Après une première connexion Google : prénom, nom (repris de Google), pseudo et pays */
function CompleteProfile({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const s = useSession();
  // prénom et nom : ceux donnés par Apple, sinon ceux du compte Google
  const [first, ...rest] = (s.user?.displayName ?? '').trim().split(/\s+/);
  const [prenom, setPrenom] = useState(s.nameHint?.prenom || first || '');
  const [nom, setNom] = useState(s.nameHint?.nom || rest.join(' '));
  const [pseudo, setPseudo] = useState(normalizePseudo((s.user?.email ?? '').split('@')[0] ?? ''));
  const [birth, setBirth] = useState('');
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const pseudoOk = normalizePseudo(pseudo).length > 2;

  const submit = async () => {
    setError(null);
    if (!prenom.trim() || !nom.trim()) return setError('Indique ton prénom et ton nom.');
    if (!pseudoOk) return setError('Ton pseudo doit avoir au moins 3 caractères.');
    if (!parseBirth(birth)) return setError('Indique ta date de naissance (JJ/MM/AAAA).');
    if (await tooYoung(birth, setError)) return;
    if (!agree) return setError(MUST_AGREE);
    tap();
    setBusy(true);
    try {
      await s.completeProfile({
        nom,
        prenom,
        pseudo,
        pays: country.name,
        telephone: phone.trim() ? `${country.dial} ${phone.trim()}` : '',
        naissance: parseBirth(birth) ?? '',
      });
      // l'écran se ferme tout seul dès que la fiche existe
    } catch (e) {
      setError(authError(e));
    } finally {
      setBusy(false);
    }
  };

  // fermer sans finir : on déconnecte, pour ne pas rester à moitié inscrit
  const cancel = () => {
    void s.signOut();
    onClose();
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <LinearGradient colors={['rgba(120,86,24,0.35)', 'transparent']} style={styles.halo} />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 30,
          paddingHorizontal: 22,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Pressable onPress={cancel} hitSlop={12} style={styles.close}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
        <Image source={LOGO} style={styles.logo} contentFit="contain" accessibilityLabel="Zembo" />
        <Text style={styles.title}>Dernière étape</Text>
        <Text style={styles.sub}>Choisis ton pseudo : c’est ton nom public sur Zembo.</Text>
        {!!s.user?.email && (
          <View style={styles.googleMail}>
            <Ionicons name={s.user.providerData.some((p) => p.providerId === 'apple.com') ? 'logo-apple' : 'logo-google'} size={14} color={colors.goldLight} />
            <Text style={styles.googleMailText}>{s.user.email}</Text>
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field style={{ flex: 1 }} label="Prénom" icon="person-outline" value={prenom} onChange={setPrenom} placeholder="Deena" autoComplete="given-name" />
          <Field style={{ flex: 1 }} label="Nom" icon="person-outline" value={nom} onChange={setNom} placeholder="Diallo" autoComplete="family-name" />
        </View>
        <Field
          label="Pseudo"
          icon="at"
          value={pseudo}
          onChange={(v) => setPseudo(normalizePseudo(v))}
          placeholder="deena"
          noCaps
          hint={pseudo ? (pseudoOk ? '✓ Ton identifiant public sur Zembo' : 'Au moins 3 caractères') : undefined}
          hintOk={pseudoOk}
        />
        <Field
          label="Date de naissance"
          icon="calendar-outline"
          value={birth}
          onChange={(v) => setBirth(formatBirth(v))}
          placeholder="JJ/MM/AAAA"
          keyboard="number-pad"
          hint={birthHint(birth)?.text ?? 'Zembo est réservé aux 18 ans et plus'}
          hintOk={birthHint(birth)?.ok}
        />
        <Text style={styles.label}>PAYS</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {COUNTRIES.map((c) => {
            const on = c.name === country.name;
            return (
              <Pressable
                key={c.name + c.dial}
                onPress={() => {
                  tap();
                  setCountry(c);
                }}
                style={[styles.country, on && styles.countryOn]}
              >
                <Text style={{ fontSize: 16 }}>{c.flag}</Text>
                <Text style={[styles.countryText, on && { color: colors.gold }]}>{c.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Field
          label="Téléphone (facultatif)"
          icon="call-outline"
          prefix={country.dial}
          value={phone}
          onChange={setPhone}
          placeholder="(514) 123-4567"
          keyboard="phone-pad"
          autoComplete="tel"
        />

        <Agree value={agree} onChange={setAgree} />

        {error && (
          <View style={styles.error}>
            <Ionicons name="alert-circle" size={16} color="#F07167" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <Pressable onPress={submit} disabled={busy} style={({ pressed }) => [{ marginTop: 20, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
          <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
            {busy ? (
              <ActivityIndicator color="#1D1405" />
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={styles.ctaText}>Entrer sur Zembo</Text>
                <Ionicons name="arrow-forward" size={19} color="#1D1405" />
              </View>
            )}
          </LinearGradient>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const TERMS_URL = 'https://zembo-claude.web.app/terms';
const PRIVACY_URL = 'https://zembo-claude.web.app/privacy';

/** Moins de 18 ans, ou une telle date donnée sur ce téléphone depuis moins de 24 heures : l'inscription s'arrête */
async function tooYoung(birth: string, say: (t: string) => void) {
  if (await ageLocked()) {
    say(AGE_LOCKED);
    return true;
  }
  if ((ageOf(parseBirth(birth)) ?? 0) >= MIN_AGE) return false;
  await rememberMinor();
  say(TOO_YOUNG);
  return true;
}

const MUST_AGREE = 'Coche la case pour accepter les conditions d’utilisation et la politique de confidentialité.';

/** Obligatoire avant de créer un compte : conditions d'utilisation + politique de confidentialité */
function Agree({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const open = (url: string) => () => void Linking.openURL(url).catch(() => {});
  return (
    <Pressable
      onPress={() => {
        tap();
        onChange(!value);
      }}
      style={styles.agree}
      hitSlop={6}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
    >
      <View style={[styles.box, value && styles.boxOn]}>{value && <Ionicons name="checkmark" size={15} color="#1D1405" />}</View>
      <Text style={styles.agreeText}>
        J’accepte les{' '}
        <Text style={styles.agreeLink} onPress={open(TERMS_URL)}>
          conditions d’utilisation
        </Text>{' '}
        et la{' '}
        <Text style={styles.agreeLink} onPress={open(PRIVACY_URL)}>
          politique de confidentialité
        </Text>{' '}
        de Zembo.
      </Text>
    </Pressable>
  );
}

// Logo « G » officiel de Google (4 couleurs), dessiné sur une grille de 48
const G_PATHS: [string, string][] = [
  ['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'],
  ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'],
  ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'],
  ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'],
];
function GoogleLogo({ size }: { size: number }) {
  return (
    <Canvas style={{ width: size, height: size }}>
      <Group transform={[{ scale: size / 48 }]}>
        {G_PATHS.map(([c, d]) => (
          <Path key={c} path={d} color={c} />
        ))}
      </Group>
    </Canvas>
  );
}

// Logo Apple (pomme), dessiné sur une grille de 384 × 512
const APPLE_PATH =
  'M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z';
function AppleLogo({ size }: { size: number }) {
  const k = size / 512;
  return (
    <Canvas style={{ width: size * 0.75, height: size }}>
      <Group transform={[{ scale: k }]}>
        <Path path={APPLE_PATH} color="#000" />
      </Group>
    </Canvas>
  );
}

function Field({
  label,
  icon,
  value,
  onChange,
  placeholder,
  keyboard,
  secure,
  noCaps,
  right,
  prefix,
  hint,
  hintOk,
  autoComplete,
  style,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  keyboard?: 'email-address' | 'phone-pad' | 'number-pad';
  secure?: boolean;
  noCaps?: boolean;
  right?: React.ReactNode;
  prefix?: string;
  hint?: string;
  hintOk?: boolean;
  autoComplete?: 'email' | 'tel' | 'given-name' | 'family-name' | 'current-password' | 'new-password';
  style?: object;
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={style}>
      <Text style={styles.label}>{label.toUpperCase()}</Text>
      <View style={[styles.field, focus && styles.fieldFocus]}>
        <Ionicons name={icon} size={17} color={focus ? colors.gold : colors.textDim} />
        {prefix && <Text style={styles.prefix}>{prefix}</Text>}
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textFaint}
          keyboardType={keyboard ?? 'default'}
          secureTextEntry={secure}
          autoCapitalize={noCaps ? 'none' : 'words'}
          autoCorrect={false}
          autoComplete={autoComplete}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={styles.input}
          selectionColor={colors.gold}
        />
        {right}
      </View>
      {hint && <Text style={[styles.hint, hintOk === true && { color: '#58D68D' }, hintOk === false && { color: '#F7A49B' }]}>{hint}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0805' },
  halo: { position: 'absolute', left: 0, right: 0, top: 0, height: 420 },
  close: {
    alignSelf: 'flex-end',
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  logo: { alignSelf: 'center', width: 280, height: 86, marginTop: 6 },
  title: {
    color: colors.text,
    fontSize: 27,
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 10,
  },
  sub: {
    color: colors.textDim,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 5,
  },
  reason: {
    marginTop: 16,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(212,175,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
  },
  reasonText: {
    color: colors.goldLight,
    fontSize: 13.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  seg: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    marginTop: 20,
    borderRadius: 16,
    backgroundColor: '#17120B',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  segItem: {
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segOn: { color: '#1D1405', fontSize: 14, fontWeight: '900' },
  segOff: { color: colors.textDim, fontSize: 14, fontWeight: '700' },
  label: {
    color: colors.textDim,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    marginTop: 16,
    marginBottom: 7,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 52,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.2)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  fieldFocus: {
    borderColor: 'rgba(212,175,55,0.7)',
    backgroundColor: 'rgba(212,175,55,0.06)',
  },
  prefix: { color: colors.gold, fontSize: 15, fontWeight: '800' },
  input: { flex: 1, color: colors.text, fontSize: 15.5, paddingVertical: 0 },
  hint: { color: colors.textFaint, fontSize: 11.5, marginTop: 6 },
  country: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  countryOn: {
    borderColor: colors.gold,
    backgroundColor: 'rgba(212,175,55,0.12)',
  },
  countryText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  forgot: { color: colors.gold, fontSize: 13, fontWeight: '700' },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(240,113,103,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(240,113,103,0.35)',
  },
  info: {
    backgroundColor: 'rgba(88,214,141,0.08)',
    borderColor: 'rgba(88,214,141,0.35)',
  },
  errorText: {
    flex: 1,
    color: '#F7A49B',
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  cta: {
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.gold,
    shadowOpacity: 0.45,
    shadowRadius: 14,
  },
  ctaText: { color: '#1D1405', fontSize: 16, fontWeight: '900' },
  switch: { color: colors.textDim, fontSize: 14 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  orLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  orText: { color: colors.textDim, fontSize: 12.5, fontWeight: '700' },
  socialRow: { flexDirection: 'row', gap: 12, marginTop: 22 },
  emailBtn: {
    marginTop: 14,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.2,
    borderColor: 'rgba(212,175,55,0.6)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  emailBtnText: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  social: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  socialText: { color: '#1F1F1F', fontSize: 15.5, fontWeight: '800' },
  agree: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    marginTop: 18,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: 'rgba(212,175,55,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  boxOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  agreeText: { flex: 1, color: colors.textDim, fontSize: 13, lineHeight: 19 },
  agreeLink: {
    color: colors.goldLight,
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  googleMail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'center',
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(212,175,55,0.1)',
  },
  googleMailText: {
    color: colors.goldLight,
    fontSize: 12.5,
    fontWeight: '700',
  },
  guest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'center',
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.55)',
  },
  guestText: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  legal: {
    color: colors.textFaint,
    fontSize: 11.5,
    textAlign: 'center',
    marginTop: 18,
    lineHeight: 16,
  },
});
