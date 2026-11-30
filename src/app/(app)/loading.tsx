/** Splash / loading screen: the mark's wedges are pressed in, like a stylus into clay. */
export default function Loading() {
  return (
    <div className="grid min-h-[60vh] place-items-center" role="status" aria-live="polite">
      <svg width="72" height="72" viewBox="0 0 64 64" aria-hidden>
        <path className="splash-wedge" d="M14 13 L26 17.75 L50 18.25 L50 19.75 L26 20.25 L14 25 Z" fill="#D6B15E" />
        <path className="splash-wedge" d="M14 26 L26 30.75 L43 31.25 L43 32.75 L26 33.25 L14 38 Z" fill="#D6B15E" />
        <path className="splash-wedge" d="M14 39 L26 43.75 L50 44.25 L50 45.75 L26 46.25 L14 51 Z" fill="#D6B15E" />
      </svg>
      <span className="sr-only">Loading</span>
    </div>
  );
}
