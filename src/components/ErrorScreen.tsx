import { Component, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { reportError } from '../lib/errors';

// Si un écran plante, l'app ne devient pas blanche : un message simple et un bouton pour reprendre.
export class ErrorScreen extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(e: unknown) {
    reportError('écran', e, true);
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <View style={styles.page}>
        <Text style={styles.title}>Un problème est survenu</Text>
        <Text style={styles.text}>L’équipe Zembo a été prévenue. Touche le bouton pour reprendre.</Text>
        <Pressable onPress={() => this.setState({ broken: false })} style={styles.btn} accessibilityRole="button">
          <Text style={styles.btnText}>Reprendre</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  text: { color: colors.textDim, fontSize: 14.5, textAlign: 'center' },
  btn: { marginTop: 10, height: 48, paddingHorizontal: 32, borderRadius: 24, justifyContent: 'center', backgroundColor: colors.gold },
  btnText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
});
