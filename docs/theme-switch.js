// The site's theme switch, for its two pages: dark, light, or as the visitor's system is, as Foxhole's own Settings →
// Theme. The window's script draws it (app/theme.js, in each page's head): dark till one's picked, on a light system
// too. It keeps the pick for the next visit, and for the live window (app/), whose storage it shares. The switch comes
// up in <div id="theme-switch">; without app/theme.js there's none, and the page is dark.
(() => {
  const box = document.getElementById("theme-switch");
  if (!box || !window.theme) return void box?.remove();
  const root = document.documentElement;
  // Theme, Dark, Light, System, as the window has them (app/fa.js, app/ru.js): the privacy page is in all three
  const WORDS = { en: ["Theme", "Dark", "Light", "System"], fa: ["طرح زمینه", "تیره", "روشن", "سیستم"], ru: ["Тема", "Тёмная", "Светлая", "Системная"] };
  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    dark: icon('<path d="M20.2 14.4A8.6 8.6 0 0 1 9.6 3.8a8.6 8.6 0 1 0 10.6 10.6z"/>'),
    light: icon('<circle cx="12" cy="12" r="4.1"/><path d="M12 2.6v2.1M12 19.3v2.1M2.6 12h2.1M19.3 12h2.1M5.35 5.35l1.5 1.5M17.15 17.15l1.5 1.5M18.65 5.35l-1.5 1.5M6.85 17.15l-1.5 1.5"/>'),
    system: icon('<rect x="3" y="4" width="18" height="12.5" rx="2.5"/><path d="M8.5 20.5h7M12 16.5v4"/>'),
  };
  const CHECK = '<svg class="ok" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

  const style = document.createElement("style");
  style.textContent = `
    /* the change, as the window's style.css has it: the new look opens in a circle from the switch, or fades in */
    :root[data-reveal="circle"]::view-transition-old(root), :root[data-reveal="circle"]::view-transition-new(root) { animation: none; mix-blend-mode: normal; }
    :root[data-reveal="fade"]::view-transition-group(root), :root[data-reveal="fade"]::view-transition-old(root), :root[data-reveal="fade"]::view-transition-new(root) { animation-duration: 0.3s; }
    :root[data-reveal] *, :root[data-reveal] *::before, :root[data-reveal] *::after { transition: none !important; }
    #theme-switch svg { width: 19px; height: 19px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    #theme-switch > button { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 99px; cursor: pointer; font: inherit; color: var(--ink-2);
      background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); transition: background 0.2s, color 0.2s; }
    #theme-switch > button:is(:hover, [aria-expanded="true"]) { color: var(--ink); background: var(--raised-on); }
    #theme-switch [role="menu"] { position: absolute; z-index: 60; top: calc(100% + 10px); right: 0; min-width: 158px; padding: 6px; border-radius: 18px;
      background: var(--pop); box-shadow: 0 0 0 1px var(--line), 0 24px 50px -18px rgb(var(--shade) / 0.9), 0 6px 16px -8px rgb(var(--shade) / 0.8); }
    #theme-switch [role="menu"] button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 12px; border: 0; border-radius: 12px; cursor: pointer;
      font-family: inherit; font-size: 14.5px; font-weight: 600; line-height: 1.3; text-align: start; color: var(--ink-2); background: none; }
    #theme-switch [role="menu"] button:is(:hover, :focus-visible) { color: var(--ink); background: rgb(var(--veil) / 0.08); }
    #theme-switch [role="menu"] button[aria-checked="true"] { color: var(--ink); }
    #theme-switch .ok { margin-inline-start: auto; width: 16px; height: 16px; stroke-width: 2.4; opacity: 0; }
    #theme-switch [aria-checked="true"] .ok { opacity: 1; }`;
  document.head.append(style);

  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-haspopup", "menu");
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  const items = theme.ALL.map((t) => {
    const b = document.createElement("button");
    b.type = "button";
    b.tabIndex = -1;
    b.dataset.pick = t;
    b.setAttribute("role", "menuitemradio");
    return b;
  });
  menu.append(...items);
  box.append(button, menu);

  /** The switch as the pick is, in the page's language. */
  function draw() {
    const [title, ...names] = WORDS[root.lang.slice(0, 2)] ?? WORDS.en;
    const now = names[theme.ALL.indexOf(theme.picked)];
    button.innerHTML = ICONS[theme.picked];
    button.title = `${title}: ${now}`;
    button.setAttribute("aria-label", button.title);
    menu.setAttribute("aria-label", title);
    menu.dir = root.lang === "fa" ? "rtl" : "ltr";
    items.forEach((b, i) => {
      b.innerHTML = `${ICONS[theme.ALL[i]]}<span>${names[i]}</span>${CHECK}`;
      b.setAttribute("aria-checked", String(theme.ALL[i] === theme.picked));
    });
  }
  function pick(t, from) {
    theme.pick(t, from);
    draw();
    dispatchEvent(new Event("themepicked")); // for the live window (index.html)
  }
  function open(on, focus) {
    menu.hidden = !on;
    button.setAttribute("aria-expanded", String(on));
    if (on) draw(), focus && items[theme.ALL.indexOf(theme.picked)].focus();
    else if (focus) button.focus();
  }

  button.addEventListener("click", (e) => open(menu.hidden, e.detail === 0)); // by the keyboard: into the menu
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (!b) return;
    open(false, e.detail === 0);
    pick(b.dataset.pick, button);
  });
  box.addEventListener("keydown", (e) => {
    if (menu.hidden) return;
    const at = items.indexOf(document.activeElement), n = items.length;
    const to = { ArrowDown: (at + 1) % n, ArrowUp: (at + n - (at < 0 ? 0 : 1)) % n, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) e.preventDefault(), items[to].focus();
    else if (e.key === "Escape") open(false, true);
    else if (e.key === "Tab") open(false);
  });
  document.addEventListener("pointerdown", (e) => box.contains(e.target) || open(false));
  // picked elsewhere: in the live window's own Settings, in another tab, or on the page a visitor comes back from
  addEventListener("storage", (e) => e.key === "theme" && pick(e.newValue));
  addEventListener("pageshow", (e) => {
    if (e.persisted) try { pick(localStorage.getItem("theme")); } catch {} // no storage
  });

  // the browser's own bar, in the page's ground
  const bar = document.querySelector('meta[name="theme-color"]');
  const paint = () => bar && (bar.content = getComputedStyle(root).getPropertyValue("--bg").trim());
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ["lang"] });
  paint();
  open(false);
  draw();
})();
