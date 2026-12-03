// ============================================================
//  EDIT THIS FILE to change each project's technical room and tech doc.
//  Put on the graduation cap in a project's info room to see it.
//
//  For each project (by slug):
//    summary   a short paragraph: how it's built, in one breath
//    stack     the main technologies
//    nodes     the architecture's parts, top to bottom: row 0 is where it starts (what the user
//              touches), each row down is a layer further toward the backend (rows 0..4).
//              col 0..2 places a part left to right within its row.
//              In the technical room each one is a box you can stand on.
//    edges     [from id, to id, what flows along it]: arrows between the boxes
//    notes     the key engineering decisions (signs in the room, a list in the tech doc)
// ============================================================
window.TECH = {
  'monka-bac': {
    summary: "One HTML file with no framework or bundler. All game state lives in a single object that is saved to the device, and every screen is drawn again from it. Capacitor wraps the same file as an Android app.",
    stack: ['Vanilla JavaScript', 'HTML5 + CSS', 'Capacitor (Android)', 'localStorage'],
    nodes: [
      { id: 'tut',   label: 'Tutorial engine',  sub: 'spotlight · click guard', col: 0, row: 0 },
      { id: 'ui',    label: 'Table UI',         sub: 'bets · chips · card peel', col: 1, row: 0 },
      { id: 'rules', label: 'Rules engine',     sub: 'shoe · third-card rules · payouts', col: 1, row: 1 },
      { id: 'state', label: 'Game state',       sub: 'bankroll · bets · hand history', col: 1, row: 2 },
      { id: 'save',  label: 'localStorage',     sub: 'snapshot · restore', col: 2, row: 3 },
      { id: 'roads', label: 'Scoreboard roads', sub: 'Big Road → derived roads', col: 0, row: 3 },
      { id: 'shell', label: 'Capacitor shell',  sub: 'Android · back button', col: 2, row: 4 }
    ],
    edges: [
      ['ui', 'rules', 'deal'], ['rules', 'state', 'record hand'], ['state', 'roads', 'history'],
      ['state', 'save', 'snapshot'], ['tut', 'ui', 'guides'], ['shell', 'save', 'hosts']
    ],
    notes: [
      "Big Eye Boy, Small Road and Cockroach Road are worked out from the Big Road's columns rather than stored, so they can never drift out of step.",
      "The tutorial runs on the real table. A capture-phase click guard only lets through the control the current step is teaching.",
      "Cards can be peeled open slowly like a real squeeze, driven by drag gestures.",
      "A built-in simulator plays 50 hands at once to fill the scoreboards for reading practice."
    ]
  },

  'bulletin': {
    summary: "A Next.js app with its own API routes in front of Postgres. A daily job gathers events from ticketing sites and community calendars, merges the duplicates and pins them to a board that every visitor can pan, filter and rearrange.",
    stack: ['Next.js 16 (App Router)', 'React 19', 'TypeScript', 'Tailwind CSS v4', 'Postgres (PGlite · Supabase)', 'Vitest', 'GitHub Actions'],
    nodes: [
      { id: 'ui',     label: 'Board UI',        sub: 'React 19 · 148 CSS papers', col: 1, row: 0 },
      { id: 'api',    label: 'API routes',      sub: '/events · /similar · /interactions', col: 1, row: 1 },
      { id: 'db',     label: 'Postgres',        sub: 'PGlite local · Supabase prod', col: 1, row: 2 },
      { id: 'rank',   label: 'Ranking',         sub: 'plain SQL · buzz · taste quiz', col: 0, row: 2 },
      { id: 'ingest', label: 'Ingestion',       sub: 'Ticketmaster · SerpApi · iCal · more', col: 1, row: 4 },
      { id: 'dedupe', label: 'Dedupe + geocode', sub: 'venue · time · title · Nominatim', col: 1, row: 3 },
      { id: 'cron',   label: 'Daily cron',      sub: '/api/cron/ingest', col: 2, row: 4 }
    ],
    edges: [
      ['ui', 'api', 'fetch · interactions'], ['api', 'db', 'search · radius'], ['db', 'rank', 'scores'],
      ['cron', 'ingest', 'refresh cities'], ['ingest', 'dedupe', 'raw listings'], ['dedupe', 'db', 'upsert events']
    ],
    notes: [
      "No canvas: every note on the board is real HTML with its own CSS paper design, in swappable packs.",
      "Search, the radius filter and ranking are all plain SQL in Postgres.",
      "PGlite (Postgres in WebAssembly) runs locally with no setup, and each test gets its own temporary database.",
      "Opens, clicks and discards are counted with salted address hashes, so a script can't game the ranking.",
      "The first visit to a city fills it in the background with after() while the board shows a loading note."
    ]
  },

  'crypt-cards': {
    summary: "Plain JavaScript with no framework or bundler. A pure, deterministic engine holds the rules and a separate UI layer draws them with the DOM and CSS transforms. Capacitor wraps it for Android.",
    stack: ['Vanilla JavaScript (ES5 IIFEs)', 'HTML5 + CSS3', 'Capacitor 8 (Android)', 'Node test runner', 'GitHub Actions'],
    nodes: [
      { id: 'app',    label: 'UI layer',       sub: 'app.js · DOM · CSS transforms', col: 1, row: 0 },
      { id: 'engine', label: 'Rules engine',   sub: 'engine.js · pure functions', col: 1, row: 1 },
      { id: 'prng',   label: 'Seeded PRNG',    sub: 'same seed, same game', col: 0, row: 2 },
      { id: 'levels', label: 'Level data',     sub: 'JSON rooms · in-game editor', col: 1, row: 2 },
      { id: 'save',   label: 'localStorage',   sub: 'progress · purse · upgrades', col: 2, row: 1 },
      { id: 'tests',  label: 'Tests',          sub: '33 Node test files', col: 2, row: 2 },
      { id: 'android', label: 'Android build', sub: 'Capacitor 8 · CI signs the AAB', col: 0, row: 0 }
    ],
    edges: [
      ['app', 'engine', 'swipe: move'], ['engine', 'app', 'new board'], ['prng', 'engine', 'seed'],
      ['levels', 'engine', 'room rules'], ['app', 'save', 'progress'], ['tests', 'engine', 'rules'], ['android', 'app', 'wraps']
    ],
    notes: [
      "The engine is pure and deterministic (seeded PRNG), so the same seed always plays out the same way. That is what makes the rules testable.",
      "Cards slide, rotate and refill with plain DOM and CSS transforms: no canvas or game framework.",
      "Rooms are JSON data, so the built-in editor can make new rooms and change card odds.",
      "ES5-style IIFEs with no bundler: the source folder is the build."
    ]
  },

  'diveman': {
    summary: "A Godot 4 game in GDScript. One autoload owns the save and works out every gameplay number from base values, skill ranks and gear. The ocean is a stack of level scenes made by a headless generator and then edited by hand.",
    stack: ['Godot 4.7', 'GDScript', 'GL Compatibility renderer', 'Web (WebAssembly, single-threaded)', 'Android · Windows'],
    nodes: [
      { id: 'data',  label: 'Data tables',     sub: 'fish · skills · gear', col: 0, row: 1 },
      { id: 'state', label: 'GameState',       sub: 'autoload · save · stats()', col: 1, row: 1 },
      { id: 'menu',  label: 'Menus',           sub: 'dive map · shop · skills · gear', col: 1, row: 0 },
      { id: 'game',  label: 'Dive scene',      sub: 'player · fish AI · boss · drones', col: 1, row: 2 },
      { id: 'levels', label: 'Level scenes',   sub: 'stacked · one long descent', col: 1, row: 3 },
      { id: 'gen',   label: 'Level generator', sub: 'headless · then hand-edited', col: 1, row: 4 },
      { id: 'out',   label: 'Exports',         sub: 'Web · Android · Windows', col: 2, row: 2 }
    ],
    edges: [
      ['data', 'state', 'base values'], ['menu', 'state', 'buy · equip'], ['state', 'game', 'stats()'],
      ['game', 'state', 'bank the haul'], ['gen', 'levels', 'writes scenes'], ['levels', 'game', 'the ocean'], ['game', 'out', 'export']
    ],
    notes: [
      "Every gameplay number comes from one function, GameState.stats(), which combines base values, skill ranks and equipped gear.",
      "Levels are generated once by a headless tool and then edited by hand; generator flags reshape the world without losing the edits.",
      "Dev flags (--shot, --sim) script input and take screenshots for automated visual checks.",
      "The web build is single-threaded, so it needs no special server headers and runs on any static host."
    ]
  },

  'fin': {
    summary: "An Electron desktop app with a React interface. Accounts link through Plaid, and everything stored on disk is encrypted with keys protected by the operating system. The interface runs sandboxed and can only ask for data to display.",
    stack: ['Electron 45', 'React 18', 'Vite 6', 'Recharts', 'Plaid (Hosted Link)', 'sql.js + AES-256-GCM', 'electron-builder'],
    nodes: [
      { id: 'ui',      label: 'Renderer',       sub: 'React 18 · sandboxed · no Node', col: 1, row: 0 },
      { id: 'preload', label: 'Preload API',    sub: 'display-only bridge', col: 1, row: 1 },
      { id: 'main',    label: 'Main process',   sub: 'Electron 45 · sync · IPC', col: 1, row: 2 },
      { id: 'plaid',   label: 'Plaid',          sub: 'Hosted Link · /transactions/sync', col: 0, row: 3 },
      { id: 'db',      label: 'Encrypted DB',   sub: 'sql.js · AES-256-GCM', col: 2, row: 3 },
      { id: 'vault',   label: 'OS key vault',   sub: 'DPAPI · macOS Keychain', col: 2, row: 4 }
    ],
    edges: [
      ['ui', 'preload', 'ask to display'], ['preload', 'main', 'IPC'], ['main', 'plaid', 'link · sync'],
      ['main', 'db', 'read · write'], ['vault', 'db', 'keys']
    ],
    notes: [
      "Bank passwords never touch the app: sign-in happens on Plaid Hosted Link in the system browser.",
      "One SQLite database (sql.js) is encrypted with AES-256-GCM, and its keys live in a vault the operating system protects.",
      "Plaid access tokens are encrypted twice: with their own key, and again inside the encrypted database.",
      "The renderer is sandboxed with context isolation, a strict Content Security Policy and blocked navigation.",
      "Sync is incremental through /transactions/sync with a saved cursor, and refreshes when data is over 4 hours old."
    ]
  }
};
