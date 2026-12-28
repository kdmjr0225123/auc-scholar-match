export interface UnsubscribeLink { userId: string; token: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[0-9a-f]{40}$/i;

/** Reads the user id and token from an unsubscribe link's hash; null if the link is incomplete. */
export function parseUnsubscribeHash(hash: string): UnsubscribeLink | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const userId = params.get('u') ?? '';
  const token = params.get('t') ?? '';
  return UUID_RE.test(userId) && TOKEN_RE.test(token) ? { userId, token } : null;
}
