// Mise en forme d'une erreur avant l'envoi (sans téléphone ni réseau : vérifiée par des tests).

export type Report = { where: string; message: string; stack: string; fatal: boolean; platform: string; version: string };

export function shrink(where: string, e: unknown, more: { fatal: boolean; platform: string; version: string }): Report {
  const err = e instanceof Error ? e : null;
  const code = (e as { code?: unknown } | null)?.code;
  const text = err ? `${err.name}: ${err.message}` : typeof e === 'string' ? e : (JSON.stringify(e) ?? String(e));
  return { where: where.slice(0, 60), message: `${code ? `[${String(code)}] ` : ''}${text}`.slice(0, 300), stack: (err?.stack ?? '').slice(0, 2000), ...more };
}

/** Deux fois la même erreur (aux chiffres près) : on ne l'envoie qu'une fois par lancement */
export const sameError = (r: Pick<Report, 'where' | 'message'>) => `${r.where}|${r.message.replace(/\d+/g, '#')}`;
