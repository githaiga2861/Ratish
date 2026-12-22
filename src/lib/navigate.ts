/** A full page load, on purpose: nothing cached from before a sign-in, sign-out or workspace change survives it. */
export function hardNavigate(path: string) {
  window.location.assign(path);
}
