// ============================================================
//  EDIT THIS FILE to put your own projects in the game.
//  Every project becomes a painting in the hub and gets its own room.
//  Platforms are built from the words below, so changing the
//  text changes the level.
// ============================================================
window.SITE = {
  name: "Max Chow",
  // Contact notes shown on the hub floor and in the text view (leave one out to hide it)
  linkedin: "https://www.linkedin.com/in/maxwell-chow-swe",
  email: "maxchowmain@gmail.com",                 // clicking it copies the address
  resume: "files/Maxwell_Chow_Resume.pdf",        // clicking "Resume" downloads it
  // The big paragraph in the hub. Each word is a platform, and the lines stack like a ladder.
  tagline: "I build games, apps and tools. These words are platforms, so jump on them, find a painting, and dive inside.",
  accent: "#ff4f2e",

  // Fields for each project:
  //   slug      used in the URL: #/p/slug
  //   url       where the far door goes ("" means no door). "play/..." links point to builds hosted with this site.
  //   verb      word on the far door (default "visit")
  //   short     one line shown in front of the painting in the hub
  //   image     the painting in the hub and the big screenshot in the room ("" shows a colored tile)
  //   portrait  true for phone-shaped screenshots: the painting and screenshot stand tall
  //   shots     extra screenshots hung in the project's room: { src, cap, portrait }
  //   deal      true: show a live baccarat card deal instead of `image`
  //   mascot    a character image that runs away from you in the room
  //   walkers   character images that pace the room's floor
  projects: [
    {
      slug: "monka-bac",
      short: "A baccarat practice table with play money only.",
      title: "Monka Bac",
      year: "2026",
      tags: ["Android", "Capacitor"],
      blurb: "A baccarat practice table with play money only. Bet Player, Banker or Tie, then read the shoe on a casino-style scoreboard with the Big Road, Big Eye Boy and Cockroach Road.",
      url: "play/monka-bac/",
      verb: "play",
      image: "images/monka-bac.png",
      deal: true,                                 // the painting and screenshot are a live baccarat deal (always a natural 8)
      mascot: "images/monka-bac/monkey.png",      // the app icon's monkey runs from you around the room
      color: "#0e7a4c"
    },
    {
      slug: "bulletin",
      short: "Every local event worth knowing about, pinned to one board.",
      title: "BulletIn",
      year: "2026",
      tags: ["Next.js", "React", "Postgres"],
      blurb: "Every local event worth knowing about, pinned to one cork board. It gathers Ticketmaster, Google Events and dozens of community calendars, merges the duplicates, and pins each event as a sticky note, flyer or poster you can pan, zoom, filter and flick away. It learns what you like.",
      url: "",
      image: "images/bulletin/01-board-desktop.jpg",
      color: "#d9480f",
      shots: [
        { src: "images/bulletin/03-zoomed-in-notes.jpg", cap: "every note is real HTML on its own paper" },
        { src: "images/bulletin/09-mobile-board.jpg", cap: "the phone layout", portrait: true },
        { src: "images/bulletin/04-detail-panel.jpg", cap: "the detail panel" },
        { src: "images/bulletin/14-tear-tab-flyers.jpg", cap: "tear-off tabs that really tear" }
      ]
    },
    {
      slug: "crypt-cards",
      short: "A pixel-art dungeon crawler on a grid of cards, where every swipe is a decision.",
      title: "Crypt Cards",
      year: "2026",
      tags: ["Vanilla JS", "Pixel art", "Android"],
      blurb: "A pixel-art dungeon crawler on a grid of cards, where every swipe is a decision. Step onto coins, potions, weapons and monsters while the board shifts in behind you. Pick a hero and three powers, hit each room's gold target, and work your way down a branching crypt.",
      url: "play/crypt-cards/",
      verb: "play",
      image: "images/crypt-cards/03-gameplay-ember-halls.jpg",
      portrait: true,
      color: "#7c3aed",
      // the game's own heroes wander the room's floor
      walkers: ["knight", "rogue", "sorcerer", "barbarian", "bard", "stormmage", "dragonkin", "yeti", "cactus", "count"]
        .map(n => "play/crypt-cards/img/sprites/players/" + n + ".png"),
      shots: [
        { src: "images/crypt-cards/02-dungeon-map.jpg", cap: "the branching crypt", portrait: true },
        { src: "images/crypt-cards/04-thunder-power.jpg", cap: "thunder strikes three monsters", portrait: true },
        { src: "images/crypt-cards/05-gameplay-frozen-cavern.jpg", cap: "the frozen cavern", portrait: true },
        { src: "images/crypt-cards/10-heroes.jpg", cap: "ten heroes to unlock", portrait: true }
      ]
    },
    {
      slug: "diveman",
      short: "One breath, one bottomless ocean. How deep will you dare to dive?",
      title: "Diveman",
      year: "2026",
      tags: ["Godot 4", "GDScript"],
      blurb: "One breath, one bottomless ocean. A portrait diving roguelite: sink through 25 levels of one continuous sea, bubble fish, drill glowing ore and race your oxygen back to an escape sub. Sell your haul, buy gear, grow a 57-node skill tree, then dive deeper.",
      url: "play/diveman/",
      verb: "play",
      image: "images/diveman/02-sunlit-shallows.jpg",
      portrait: true,
      color: "#0284c7",
      shots: [
        { src: "images/diveman/08-boss-shark.jpg", cap: "the boss shark arena", portrait: true },
        { src: "images/diveman/06-midnight-trench.jpg", cap: "3.6 km down", portrait: true },
        { src: "images/diveman/01-dive-planner-map.jpg", cap: "the dive planner", portrait: true },
        { src: "images/diveman/12-skill-tree.jpg", cap: "the skill tree", portrait: true }
      ]
    },
    {
      slug: "fin",
      short: "One private dashboard for a household's net worth, encrypted on your own computer.",
      title: "Fin Board",
      year: "2026",
      tags: ["Electron", "React", "Plaid"],
      blurb: "One private dashboard for a household's net worth. A desktop app that pulls bank, card and brokerage accounts into a single view through Plaid, per person or for everyone, with a daily history and every stock position. All data stays encrypted on your own computer.",
      url: "play/fin-board/",
      verb: "demo",
      image: "images/fin/01-dashboard-overview.jpg",
      color: "#b7791f",
      shots: [
        { src: "images/fin/03-person-filter.jpg", cap: "one click narrows it to one person" },
        { src: "images/fin/05-stock-positions.jpg", cap: "positions by brokerage account" },
        { src: "images/fin/08-add-account-dialog.jpg", cap: "sign in on Plaid's page, never in the app" },
        { src: "images/fin/02-dashboard-light.jpg", cap: "light mode follows the OS" }
      ]
    }
  ]
};
