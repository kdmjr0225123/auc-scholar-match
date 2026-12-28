// The page students see when they click Unsubscribe. It lives on elevaid.app
// because supabase.co serves function HTML as plain text. The user id and token
// go in the URL fragment so they stay out of page-view logs and referrers.
const UNSUBSCRIBE_PAGE = "https://elevaid.app/unsubscribe";

export function unsubscribePageUrl(userId: string, token: string): string {
  return `${UNSUBSCRIBE_PAGE}#${new URLSearchParams({ u: userId, t: token })}`;
}
