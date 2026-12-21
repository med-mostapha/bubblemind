/**
 * Sends the browser to the login flow. /api/auth is an API route that
 * redirects to ScaleKit, so it needs a full page load: router.push can't
 * open it.
 */
export function redirectToLogin() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/api/auth");
}
