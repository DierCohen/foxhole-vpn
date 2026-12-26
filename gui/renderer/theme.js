// The theme (Settings → Theme: dark, light, or as the system is), as <html data-theme="dark|light">, which style.css and
// fox3d.js draw by. A script of its own, before the stylesheet and not deferred, so that a light window doesn't start
// dark. What's picked is settings.json's (the core's theme.ts); this window's storage has a copy, as the state comes later.
window.theme = (() => {
  const root = document.documentElement;
  const SYSTEM_LIGHT = matchMedia("(prefers-color-scheme: light)");
  const ALL = ["dark", "light", "system"];
  const kept = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {} // no storage
  };
  const keep = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  };
  let picked = ALL.includes(kept("theme")) ? kept("theme") : "dark"; // till one's picked: dark (theme.ts FIRST_THEME)
  // Linux says what its look is a moment after the start (over D-Bus), and light till then: with System, the window
  // starts as it last was, till the system's said or a second has gone
  let early = picked === "system" && window.foxhole?.platform === "linux" ? kept("theme-look") : null;
  const looks = () => (picked !== "system" ? picked : early ?? (SYSTEM_LIGHT.matches ? "light" : "dark"));
  let look = (root.dataset.theme = looks()); // what the window looks, or is turning to
  let turning = null; // the change under way

  /**
   * Runs `change`, which turns the window light or dark, over a picture of it as it was: from `el`, the button that
   * asked, the new look opens in a circle; with no `el` (the system's own change), or with Reduce Motion, it fades in.
   * At once with null (the website's live window: its page shows the change), where a page can't (an older browser, on
   * the website), and while nobody sees it.
   */
  function reveal(change, el) {
    if (el === null || !document.startViewTransition || document.hidden) return change();
    const from = root.dataset.motion !== "still" && el?.getBoundingClientRect();
    root.dataset.reveal = from ? "circle" : "fade";
    const view = (turning = document.startViewTransition(change)); // one still under way ends there
    if (from) {
      const x = from.left + from.width / 2;
      const y = from.top + from.height / 2;
      const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      view.ready
        .then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 550, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" }))
        .catch(() => {}); // not drawn (the window went out of sight): it's changed all the same
    }
    void view.finished.finally(() => {
      if (turning !== view) return; // another has begun: that's its own now
      turning = null;
      delete root.dataset.reveal;
    });
  }

  function draw(el) {
    if (picked === "system" && !early) keep("theme-look", looks());
    if (looks() === look) return; // already turning to it: what's picked and the system's word of it come at almost the same time
    look = looks();
    reveal(() => (root.dataset.theme = look), el);
  }
  const systemSaid = () => ((early = null), draw());
  if (early) setTimeout(systemSaid, 1000);
  SYSTEM_LIGHT.addEventListener("change", systemSaid);

  return {
    ALL,
    get picked() {
      return picked;
    },
    /** `t` from now on, opening from `el` where the window's look changes with it. */
    pick(t, el) {
      if (!ALL.includes(t) || t === picked) return;
      picked = t;
      early = null;
      keep("theme", t);
      draw(el);
    },
  };
})();
