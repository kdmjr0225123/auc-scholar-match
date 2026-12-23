/**
 * Owner "View as student" preview is carried by ?preview=1. It grants
 * nothing by itself — ProtectedRoute only honors it for the owner/admin —
 * but student-page links must preserve it or the owner bounces to /console
 * mid-preview. Returns the suffix to append to an internal path.
 */
export function isPreview(search: string): boolean {
  return new URLSearchParams(search).get('preview') === '1';
}

export function previewSuffix(search: string): string {
  return isPreview(search) ? '?preview=1' : '';
}
