// Portfolio nav for the hosted builds in play/*: an Eject button (back to the portfolio hub,
// standing in front of this project's painting) and a Doc button (this project's info room).
// Each game's index.html loads it with <script src="../nav.js" defer></script>.
(() => {
  const folder = location.pathname.split('/').filter(Boolean).slice(-1)[0] === 'index.html'
    ? location.pathname.split('/').filter(Boolean).slice(-2)[0]
    : location.pathname.split('/').filter(Boolean).slice(-1)[0];
  // play/<folder> → project slug in projects.js, and where the buttons sit so they don't cover the
  // game's own controls: pos on wide screens, npos on phones (≤600px), plus any phone-only CSS for the game.
  const GAMES = {
    // on phones the nav takes the place of the decorative card logo in the header
    'monka-bac':   { slug: 'monka-bac',   pos: 'bl', npos: 'tl', ncss: '.top .logo { visibility: hidden; width: 66px; }' },
    'crypt-cards': { slug: 'crypt-cards', pos: 'tl', npos: 'tl' },
    'diveman':     { slug: 'diveman',     pos: 'tl', npos: 'tl' },
    'fin-board':   { slug: 'fin',         pos: 'bl', npos: 'bl' }
  };
  const g = GAMES[folder];
  if (!g) return;
  const home = new URL('../../', location.href).href;

  const css = `
  #pf-nav { position: fixed; z-index: 2147483000; display: flex; gap: 6px; padding: 5px;
    background: rgba(18, 16, 12, .72); border: 1px solid rgba(255,255,255,.22); border-radius: 999px;
    box-shadow: 0 4px 14px rgba(0,0,0,.35); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
    font: 600 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif; }
  #pf-nav { left: max(10px, env(safe-area-inset-left)); }
  #pf-nav[data-pos="tl"] { top: max(10px, env(safe-area-inset-top)); }
  #pf-nav[data-pos="bl"] { bottom: max(10px, env(safe-area-inset-bottom)); }
  #pf-nav a { position: relative; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 50%;
    color: #f2ede3; text-decoration: none; transition: background .15s; }
  #pf-nav a:hover, #pf-nav a:focus-visible { background: rgba(255,255,255,.16); outline: none; }
  #pf-nav svg { width: 20px; height: 20px; }
  #pf-nav a span { position: absolute; left: 50%; top: calc(100% + 8px); transform: translateX(-50%); white-space: nowrap;
    padding: 4px 8px; border-radius: 6px; background: rgba(18,16,12,.9); color: #f2ede3; opacity: 0; pointer-events: none; transition: opacity .15s; }
  #pf-nav[data-pos="bl"] a span { top: auto; bottom: calc(100% + 8px); }
  #pf-nav a:hover span, #pf-nav a:focus-visible span { opacity: 1; }
  @media (max-width: 600px) {
    #pf-nav { gap: 2px; padding: 3px; left: max(8px, env(safe-area-inset-left)); }
    #pf-nav a { width: 30px; height: 30px; }
    #pf-nav svg { width: 17px; height: 17px; }
    #pf-nav[data-npos="tl"] { top: max(11px, env(safe-area-inset-top)); bottom: auto; }
    #pf-nav[data-npos="bl"] { bottom: max(8px, env(safe-area-inset-bottom)); top: auto; }
    #pf-nav[data-npos="tl"] a span { top: calc(100% + 8px); bottom: auto; }
    #pf-nav[data-npos="bl"] a span { top: auto; bottom: calc(100% + 8px); }
    ${g.ncss || ''}
  }`;

  // ⏏ eject: triangle over a bar. Doc: a page with a folded corner and text lines.
  const EJECT = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 4 3.5 14.5h17z"/><rect x="3.5" y="17" width="17" height="3" rx="1"/></svg>';
  const DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/><path d="M8.5 12.5h7M8.5 16h7"/></svg>';

  function mount() {
    if (document.getElementById('pf-nav')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const nav = document.createElement('nav');
    nav.id = 'pf-nav'; nav.dataset.pos = g.pos; nav.dataset.npos = g.npos; nav.setAttribute('aria-label', 'Portfolio');
    nav.innerHTML =
      `<a href="${home}#/" aria-label="Eject: back to the portfolio">${EJECT}<span>back to portfolio</span></a>` +
      `<a href="${home}#/p/${g.slug}" aria-label="About this project">${DOC}<span>about this project</span></a>`;
    // land back in front of this project's painting
    nav.firstChild.addEventListener('click', () => { try { sessionStorage.setItem('lastSlug', g.slug); } catch (e) {} });
    // keep game key handlers from seeing clicks/keys aimed at the nav
    ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach(t => nav.addEventListener(t, e => e.stopPropagation()));
    document.body.appendChild(nav);
  }
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
})();
