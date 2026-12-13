import { Text } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

/** Le petit bouclier d'un modérateur, à côté de son nom (se pose dans un Text) */
export function ModBadge() {
  return (
    <Text style={{ color: '#D9B85D', fontSize: 11, fontWeight: '800' }}>
      {' '}
      <MaterialCommunityIcons name="shield-check" size={12} color="#D9B85D" /> Modo
    </Text>
  );
}
