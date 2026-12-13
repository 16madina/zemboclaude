// Commentaires d'un live : petits calculs sans accès au téléphone ni au réseau.

/** « jusqu'à 21:05 », ou « pour ce live » */
export function silenceText(until: number, now = Date.now()) {
  if (until - now > 12 * 3_600_000) return 'pour ce live';
  const d = new Date(until);
  return `jusqu’à ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Les commentaires effacés : ils ont disparu de la liste sans être les plus anciens (la liste ne garde que les derniers) */
export function goneIds(before: { id: string; at: number }[], now: { id: string; at: number }[]) {
  const here = new Set(now.map((m) => m.id));
  const oldest = now.length ? Math.min(...now.map((m) => m.at)) : 0;
  return before.filter((m) => !here.has(m.id) && m.at >= oldest).map((m) => m.id);
}
