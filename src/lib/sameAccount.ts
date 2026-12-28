type Account = { id: string; email?: string } | null | undefined;

/**
 * True when an auth event is about the account that is already signed in.
 * supabase-js sends SIGNED_IN every time the tab regains focus and
 * TOKEN_REFRESHED about hourly, each with a new user object. Treating those as
 * a fresh sign-in unmounts the page and loses whatever the student was typing.
 */
export function isSameAccount(current: Account, next: Account): boolean {
  return !!current && !!next && current.id === next.id && current.email === next.email;
}
