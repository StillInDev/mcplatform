// Portfolio nav for the hosted builds in play/*: a Home button (back to the portfolio hub,
// standing in front of this project's painting) and a Doc button (this project's info room).
// Each game's index.html loads it with <script src="../nav.js" defer></script>.
(() => {
  const folder = location.pathname.split('/').filter(Boolean).slice(-1)[0] === 'index.html'
    ? location.pathname.split('/').filter(Boolean).slice(-2)[0]
    : location.pathname.split('/').filter(Boolean).slice(-1)[0];
  // play/<folder> → project slug in projects.js. The nav always sits in the top-left corner; `css` is
  // any per-app CSS that makes room for it so it doesn't cover the app's own controls.
  const GAMES = {
    // when the table column reaches the corner, the nav takes the place of the decorative card logo
    'monka-bac':   { slug: 'monka-bac',   css: '@media (max-width: 720px) { .top .logo { visibility: hidden; width: 66px; } }' },
    'crypt-cards': { slug: 'crypt-cards' },
    'diveman':     { slug: 'diveman' },
    // the dashboard's title block steps right so the nav sits beside it, like a back button
    'fin-board':   { slug: 'fin', css: '.app-header .brand { padding-left: 92px; min-height: 48px; }' }
  };
  const g = GAMES[folder];
  if (!g) return;
  const home = new URL('../../', location.href).href;

  const css = `
  #pf-nav { position: fixed; z-index: 2147483000; display: flex; gap: 6px; padding: 5px;
    background: rgba(18, 16, 12, .72); border: 1px solid rgba(255,255,255,.22); border-radius: 999px;
    box-shadow: 0 4px 14px rgba(0,0,0,.35); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
    font: 600 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif; }
  #pf-nav { left: max(10px, env(safe-area-inset-left)); top: max(10px, env(safe-area-inset-top)); }
  #pf-nav a { position: relative; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 50%;
    color: #f2ede3; text-decoration: none; transition: background .15s; }
  #pf-nav a:hover, #pf-nav a:focus-visible { background: rgba(255,255,255,.16); outline: none; }
  #pf-nav svg { width: 20px; height: 20px; }
  #pf-nav a span { position: absolute; left: 50%; top: calc(100% + 8px); transform: translateX(calc(-50% + var(--shift, 0px))); white-space: nowrap;
    padding: 4px 8px; border-radius: 6px; background: rgba(18,16,12,.9); color: #f2ede3; opacity: 0; pointer-events: none; transition: opacity .15s; }
  #pf-nav a:hover span, #pf-nav a:focus-visible span { opacity: 1; }
  @media (max-width: 600px) {
    #pf-nav { gap: 2px; padding: 3px; left: max(8px, env(safe-area-inset-left)); top: max(11px, env(safe-area-inset-top)); }
    #pf-nav a { width: 30px; height: 30px; }
    #pf-nav svg { width: 17px; height: 17px; }
  }
  ${g.css || ''}`;

  // Home: a house with a door. Doc: a page with a folded corner and text lines.
  const HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/></svg>';
  const DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/><path d="M8.5 12.5h7M8.5 16h7"/></svg>';

  function mount() {
    if (document.getElementById('pf-nav')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const nav = document.createElement('nav');
    nav.id = 'pf-nav'; nav.setAttribute('aria-label', 'Portfolio');
    nav.innerHTML =
      `<a href="${home}#/" aria-label="Portfolio">${HOME}<span>portfolio</span></a>` +
      `<a href="${home}#/p/${g.slug}" aria-label="About this project">${DOC}<span>about this project</span></a>`;
    // Follow the nav's links ourselves, at the window in the capture phase: that runs before any game's
    // own handlers, so a game that swallows clicks or keys (Monka Bac's tutorial cancels every click
    // outside the step it's teaching; age gates, modals) can't stop the way home.
    const follow = (a, e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      // home: land back in front of this project's painting, and come back out of it
      // (the hub plays its coming-out-of-the-painting animation)
      if (a === nav.firstChild) { try { sessionStorage.setItem('lastSlug', g.slug); sessionStorage.setItem('emerge', g.slug); } catch (err) {} }
      location.href = a.href;
    };
    addEventListener('click', e => { const a = e.target instanceof Element && e.target.closest('#pf-nav a'); if (a) follow(a, e); }, true);
    addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const a = document.activeElement instanceof Element && document.activeElement.closest('#pf-nav a');
      if (a) follow(a, e);
    }, true);
    // Edge detection: a label is centred under its button, so near the screen's left edge it would be
    // cut off. Just before it shows, measure it and slide it back inside the screen (8px margin).
    nav.querySelectorAll('a').forEach(a => {
      const tip = a.querySelector('span');
      const fit = () => {
        tip.style.setProperty('--shift', '0px');
        const r = tip.getBoundingClientRect(), m = 8, vw = document.documentElement.clientWidth;
        const shift = Math.max(0, m - r.left) - Math.max(0, r.right - (vw - m));
        tip.style.setProperty('--shift', shift + 'px');
      };
      a.addEventListener('mouseenter', fit);
      a.addEventListener('focus', fit);
    });
    // keep game key handlers from seeing clicks/keys aimed at the nav
    ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach(t => nav.addEventListener(t, e => e.stopPropagation()));
    document.body.appendChild(nav);
  }
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
})();
