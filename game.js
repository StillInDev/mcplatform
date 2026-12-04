// Platformer portfolio: every word (.word) and image (.pic) on the page is a one-way platform.
(() => {
  const S = window.SITE;
  const H = 900;          // world height in px (the page scales to fit the screen)
  const GROUND = 820;     // y of the floor
  const P = { acc: 3000, air: 2100, fric: 2800, max: 340, g: 2400, jump: 900, fall: 1150, coyote: 0.1, buffer: 0.13,
              slide: 60,        // wall-cling slide speed (px/s)
              wj: 1150,         // wall-jump launch speed
              wjLock: 0.18,     // seconds of reduced steering after a wall jump
              sweep: 1.2,       // seconds for the aim line to go 0° → 60° → 0°
              aimMax: 60,       // widest aim angle (degrees above horizontal)
              grace: 0.14,      // keep clinging this long after letting go, so you can switch arrows
              airJumps: 1,      // extra jumps in mid-air (1 = double jump)
              airJump: 0.85,    // mid-air jump strength, as a share of the ground jump
              sprint: 1.4,      // double-tap a direction on the ground: top speed x this while you hold it
              tapGap: 0.28,     // seconds between the two taps
              // head dive (↓ in mid-air): a short hang, then head-first down and forward, fast
              plungeHang: 0.07, plungeVy: 1250, plungeMax: 1750, plungeVx: 260, plungeAngle: 135,
              rollTime: 0.36, rollVx: 380 };   // after a dive's slam: a forward roll this long, starting this fast

  const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches;   // a phone or tablet
  // the visitor asked their device to reduce motion: islands hold still, the tunnel doesn't bank,
  // shake or swoop in on a crash, and the white flash is gone
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const world = document.getElementById('world');
  const below = document.getElementById('below');
  const hudTitle = document.getElementById('hud-title');
  const fade = document.getElementById('fade');

  let L = null;                 // current level: { width, doors, near }
  let root = null;              // the level's own layer (the two looped copies are clones of it)
  let platforms = [];
  let cam = 0, scale = 1, offY = 0;
  let lastSlug = null, busy = false, paused = false;
  try { lastSlug = sessionStorage.getItem('lastSlug'); } catch (e) {}
  const me = { x: 60, y: 0, w: 26, h: 34, vx: 0, vy: 0, ground: false, coyote: 0, buffer: 0, face: 1, drop: 0, on: null, sx: 1, sy: 1, el: null,
               wall: 0, cling: 0, aimT: 0, lock: 0, wj: false,     // wall: +1 wall on the right, -1 on the left
               airJumps: 1,                                        // double jump: refilled on landing and on a wall
               sprint: 0 };                                        // sprinting: the direction (±1), or 0
  let solids = [];   // room screenshots: solid boxes you can stand on and cling to
  let holes = [];    // hub paintings: touch one and you dive in
  let dive = null, leaving = false;   // leaving: a dive sent us to another page
  let emerge = null;                  // coming back out of a painting
  const viewport = document.getElementById('viewport');
  let aimEl = null, aimLine = null;
  const keys = {}, touch = {};

  // ---------- helpers for building levels ----------
  const mk = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const right = (e) => e.offsetLeft + e.offsetWidth;
  const initials = (s) => s.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

  // Text block. Each word becomes its own platform. Use `bottom` instead of `y` to
  // anchor a paragraph to its last line so it always starts near the floor.
  function text(o) {
    const b = mk('div', 'block ' + (o.cls || ''), root);
    b.style.left = o.x + 'px';
    b.style.fontSize = o.size + 'px';
    if (o.bottom != null) b.style.bottom = (H - o.bottom) + 'px'; else b.style.top = o.y + 'px';
    if (o.w) b.style.width = o.w + 'px'; else b.style.whiteSpace = 'nowrap';
    if (o.lh) b.style.lineHeight = o.lh;
    if (o.color) b.style.color = o.color;
    String(o.text).split(/\s+/).filter(Boolean).forEach((w, i) => {
      if (i) b.appendChild(document.createTextNode(' '));
      mk('span', o.solid === false ? '' : 'word', b).textContent = w;
    });
    return b;
  }

  function pic(o) {
    const b = mk('div', 'block pic ' + (o.cls || ''), root);
    Object.assign(b.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px' });
    if (o.deal) {
      dealTable(b, o.w, o.h);
    } else if (o.src) {
      const im = mk('img', '', b); im.src = o.src; im.alt = o.alt || ''; im.draggable = false;
    } else {
      const f = mk('div', 'fallback', b); f.style.backgroundColor = o.color; f.textContent = initials(o.alt || '?');
    }
    return b;
  }

  // A door standing on the floor, or on a raised surface whose top is at y = o.floor.
  function door(o) {
    const d = mk('div', 'door', root);
    const floor = o.floor ?? GROUND;
    d.style.left = o.x + 'px';
    d.style.bottom = (H - floor) + 'px';
    if (o.color) d.style.setProperty('--door', o.color);
    mk('div', 'label', d).textContent = o.label;
    mk('div', 'knob', d);
    mk('div', 'prompt', d).textContent = '↑';
    d.dataset.door = L.doors.length;   // so a click on it (or on its looped copy) finds this door
    L.doors.push({ x: o.x, w: 76, floor, el: d, go: o.go, slug: o.slug });
    return d;
  }

  // A one-way ledge (land on it from above, like a word) drawn as a floating island of rock with a
  // grassy top and roots hanging underneath. `top` is the walkable surface.
  function island(o) {
    const b = mk('div', 'island ledge ' + (o.cls || ''), root);
    Object.assign(b.style, { left: o.x + 'px', top: o.top + 'px', width: o.w + 'px' });
    // The rock is three strata stacked under the grass: a light top band across the full width, a
    // middle layer a little narrower and deeper, and a dark core that hangs lowest in the middle.
    // Each has its own jagged underside; flecks, cracks and a shaded right side give it depth.
    const w = o.w, seed = o.x * 0.013;
    const jag = (i, s) => 0.72 + 0.28 * Math.sin(i * 2.3 + s);
    const tier = (x0, x1, top, depth, s, n = 12) => {
      const pts = [`${x0.toFixed(1)},${top}`];
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t;
        pts.push(`${x.toFixed(1)},${(top + 4 + depth * Math.sin(Math.PI * t) * jag(i, s)).toFixed(1)}`);
      }
      pts.push(`${x1.toFixed(1)},${top}`);
      return pts.join(' ');
    };
    const H = 82;
    const flecks = Array.from({ length: 9 }, (_, i) => {
      const t = 0.12 + 0.76 * ((Math.sin(i * 12.9898 + seed) * 43758.5453) % 1 + 1) % 1;
      const y = 18 + (i % 3) * 11 + (i % 2) * 4;
      return `<ellipse cx="${(t * w).toFixed(1)}" cy="${y}" rx="${2.2 + (i % 3)}" ry="${1.6 + (i % 2)}"/>`;
    }).join('');
    const A = tier(0, w, 10, 12, seed), B = tier(w * 0.06, w * 0.94, 18, 26, seed + 1), C = tier(w * 0.2, w * 0.8, 28, 34, seed + 2);
    const clip = 'isl-' + Math.round(o.x);   // shading, flecks and cracks stay inside the rock
    b.innerHTML = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" aria-hidden="true">
      <defs><clipPath id="${clip}"><polygon points="${A}"/><polygon points="${B}"/><polygon points="${C}"/></clipPath></defs>
      <polygon class="rock-c" points="${C}"/>
      <polygon class="rock-b" points="${B}"/>
      <polygon class="rock-a" points="${A}"/>
      <g clip-path="url(#${clip})">
        <rect class="rock-shade" x="${w * 0.64}" y="0" width="${w * 0.36}" height="${H}"/>
        <g class="flecks">${flecks}</g>
        <path class="cracks" d="M${w * 0.22} 22 l 8 7 l -3 6 M${w * 0.5} 30 l -6 9 l 5 5 M${w * 0.71} 21 l 5 8"/>
      </g>
      <path class="roots" d="M${w * 0.3} 40 q -6 12 2 24 M${w * 0.62} 44 q 8 10 0 20 M${w * 0.45} 58 q -4 8 3 14"/>
      <rect class="top" x="-2" y="0" width="${w + 4}" height="14" rx="7"/>
    </svg>`;
    return b;
  }

  // ---------- the hub ----------
  function buildHub() {
    const n = S.projects.length;

    // On a narrow screen (a phone held upright, ~600px of the world across) everything you see first
    // stacks in one column under the name: the tagline lines up under it, and the control hints move
    // up into the empty sky above it, instead of off to the sides where they'd be cut off.
    const narrow = innerWidth / scale < 1000;
    const tag = text({ x: narrow ? 150 : 250, bottom: 760, w: 440, size: 28, lh: 2.35, cls: 'para', text: S.tagline });
    const name = text({ x: 150, y: 0, size: 96, cls: 'display', text: S.name });
    name.style.top = (tag.offsetTop - 150) + 'px';

    // control hints: the keys on a computer, the on-screen buttons on a phone
    (TOUCH ? ['drag anywhere  move', 'jump button  jump, twice', 'drag down  dive · drop', 'drag up at a door  go in']
           : ['← →  move', 'space  jump, twice', '↓  drop down', 'jump into a painting']).forEach((t, i) =>
      narrow ? text({ x: 156, y: name.offsetTop - 200 + i * 24, size: 15, cls: 'mono ghost hint', solid: false, text: t })
             : text({ x: 36, y: 610 + i * 26, size: 14, cls: 'mono ghost hint', solid: false, text: t }));
    // (on a phone they sit higher, clear of the race times line, and fade while a race's pads are out)
    // two races start from the name: stand on "Max" or "Chow" and press ↓. Each shows its own
    // recent / best line above its word (Chow's sits a line higher so the two don't run together).
    const [maxW, chowW] = name.querySelectorAll('.word');
    L.maxWord = maxW;
    L.raceStarts = { max: maxW, chow: chowW };
    // (the lines hang off the words themselves, so they stay put if the web font loads late and reflows the name)
    L.raceHints = {};
    for (const [id, w] of Object.entries(L.raceStarts)) {
      L.raceHints[id] = mk('span', 'race-line ' + id, w);
      L.raceHints[id].textContent = relayHintText(id);
    }

    const projectsSign = text({ x: 740, y: 700, size: 34, cls: 'accent', text: 'projects →' });
    // where the top-left title's two parts teleport you: "Max Chow" → the name, "projects" → this sign
    L.jumpTo = { name: L.maxWord, here: projectsSign.querySelector('.word') };

    // Every project gets the same slot: tags / name / a one-line description whose words climb like a
    // ladder, and above them a floating island (all the same width, all at the same height) holding the
    // painting (jump in to play) and the door to the project's info room. The gap between islands is a
    // running double jump, so you can hop from project to project; each island bobs on its own rhythm.
    const ISLAND_W = 18 + 250 + 14 + 76 + 18;   // margin, painting space, gap, door, margin
    const ISLAND_GAP = 210;                     // edge to edge: a comfortable running double jump
    const START = 980, GAP = ISLAND_W + ISLAND_GAP;
    const slots = S.projects.map((p, i) => {
      const x = START + i * GAP + 10;
      const short = p.short || (p.blurb || '').split(/(?<=\.)\s/)[0];
      const desc = text({ x, bottom: 768, w: 330, size: 21, lh: 2.3, cls: 'para', text: short });
      const title = text({ x, y: 0, w: 360, size: 54, cls: 'display', color: p.color, text: p.title });
      title.style.top = (desc.offsetTop - title.offsetHeight - 6) + 'px';
      const tags = text({ x, y: title.offsetTop - 30, size: 13, cls: 'mono ghost', text: [p.year, ...(p.tags || [])].join(' · ') });
      return { p, i, x, tagsTop: tags.offsetTop };
    });
    // one shared height: the island's rock (about 86px deep, roots and shadow included) clears the
    // highest tags line of any project even at the bottom of its bob, with a little air to spare
    const ROCK_DEPTH = 86, BOB_MAX = 7, AIR = 8;
    const top = Math.min(...slots.map(s => s.tagsTop)) - ROCK_DEPTH - BOB_MAX - AIR;
    // the painting hovers above the island, its bottom higher than the door's top, so you have to
    // jump on purpose to get in (walking past or up to the door won't pull you in)
    const LIFT = 118 + 24;   // door height + a gap
    for (const { p, i, x } of slots) {
      const pw = p.portrait ? 160 : 250, ph = p.portrait ? 250 : 190;   // phone-shaped projects hang tall
      const ix = x - 10;
      const art = painting(p, ix + 18 + (250 - pw) / 2, pw, ph, top - LIFT);
      L.art.get(art).floor = top;
      const d = door({ x: ix + 18 + 250 + 14, floor: top, label: 'info', color: p.color, slug: p.slug, go: () => { location.hash = '#/p/' + p.slug; } });
      const isl = island({ x: ix, top, w: ISLAND_W, cls: (ROOM_THEMES[p.slug] || {}).island || '' });
      // bobbing: the island (and its door) drifts a few px up and down on its own period and phase;
      // the painting above it stays perfectly still
      L.bobs.push({ isl, door: d, amp: 4.5 + rnd(i, 33) * 2.5, period: 2.6 + rnd(i, 34) * 1.6, phase: rnd(i, 35) * 6.28, dy: 0,
                    dx: 0, rx: 0, ry: 0, tx: 0, ty: 0 });   // r*: the island race's offset, gliding toward t*
    }

    const endX = START + n * GAP;
    // "more soon." is a warp: touch it to fall into the endless tunnel. It hangs high enough that the
    // swirl clears your head, so you can walk underneath it along the floor without being pulled in.
    const SIGN_Y = 570;
    const sign = text({ x: endX, y: SIGN_Y, size: 44, cls: 'outline warp-sign', text: 'more soon.' });
    const vx = endX + sign.offsetWidth / 2, vy = SIGN_Y + sign.offsetHeight / 2;
    L.warp = { el: sign, vortex: deco('vortex', vx - 120, vy - 120, vortexSVG(), false) };
    // the attic's ladder, past "more soon", just before the world loops back round to the name
    addLadder(endX + 560);
    L.width = endX + 760;
    // notes on the floor, from the start: where to go, and how to reach me
    L.notes = [{ x: 40, text: 'keep walking  →' }];
    if (S.linkedin) L.notes.push({ x: 300, text: 'linkedin  ↗', href: S.linkedin });
    if (S.resume) L.notes.push({ x: 520, text: 'Resume  ↓', href: S.resume, download: 'Maxwell_Chow_Resume.pdf' });
    if (S.email) L.notes.push({ x: 730, text: S.email, copy: S.email });
    L.notes.push({ x: 1080, text: secretsText(), id: 'secrets' });

    for (const [el, info] of L.art) if (info.slug === lastSlug) return el.offsetLeft + el.offsetWidth / 2 - me.w / 2;
    // On a narrow screen (a phone held upright) the view is only ~600px of the world wide, so start
    // a little further right, where the camera frames the whole name instead of cutting it off.
    const viewW = innerWidth / scale;
    if (viewW < 1000) {
      const nameC = name.offsetLeft + name.offsetWidth / 2;
      return Math.max(80, nameC - viewW / 2 + viewW * CAM_LEAD - me.w / 2 - CAM_LOOK);
    }
    return 80;
  }

  // A project painting (a hole you dive into): opens the live build, or the info room if there is none.
  // In the hub paintings share a bottom edge at y=740, so you can always walk underneath them; on an
  // island the painting hovers high above the surface (`bottom`), so its label goes just underneath it.
  function painting(p, x, w, h, bottom = 740) {
    const art = pic({ x, y: bottom - h, w, h, src: p.image, deal: p.deal, color: p.color, alt: p.title, cls: 'painting' });
    art.style.setProperty('--c', p.color);
    art.dataset.art = L.art.size;   // its index among the level's paintings (holes keep the same order)
    L.art.set(art, { slug: p.slug, go: p.url ? () => { window.location.href = p.url; } : () => { location.hash = '#/p/' + p.slug; } });
    const label = p.url ? 'jump in: ' + (p.verb || 'visit') : 'jump in: info';
    art._label = text({ x: x + w / 2 - 44, y: bottom === 740 ? 752 : bottom + 6, size: 13, cls: 'mono ghost', solid: false, text: label });
    return art;
  }

  // ---------- room themes: scenery that isn't platforms ----------
  // Decorations never collide. `fg` ones are drawn in front of the ninja (foreground).
  function deco(cls, x, y, html, fg) {
    const e = mk('div', 'deco ' + cls + (fg ? ' fg' : ''), root);
    e.style.left = x + 'px'; e.style.top = y + 'px';
    e.innerHTML = html;
    e.setAttribute('aria-hidden', 'true');
    return e;
  }
  // ---------- settings (kept in the attic) and sound ----------
  // Music, sound effects and screen shake, saved in this browser. Music starts off (it's a portfolio,
  // nobody wants a surprise soundtrack); effects and shake start on.
  // Music and effects are volumes, 0 (off) to 8 (full); shake is on or off (it's only in the tunnel).
  const SET = { music: 0, sfx: 5, shake: false, muted: false };
  try { Object.assign(SET, JSON.parse(localStorage.getItem('pf-settings') || '{}')); } catch (e) {}
  if (typeof SET.music === 'boolean') SET.music = SET.music ? 5 : 0;   // older saves were on/off
  if (typeof SET.sfx === 'boolean') SET.sfx = SET.sfx ? 5 : 0;
  SET.music = clampN(SET.music); SET.sfx = clampN(SET.sfx);
  function clampN(v) { return Math.max(0, Math.min(8, Math.round(+v || 0))); }
  const saveSet = () => { try { localStorage.setItem('pf-settings', JSON.stringify(SET)); } catch (e) {} };

  // Everything is made on the fly with WebAudio (no sound files): little blips, thuds and chimes for
  // the effects, and a soft generated loop for the music. The audio only starts after you've pressed
  // or tapped something (browsers insist), so it wakes up on the first key or tap.
  const SND = (() => {
    let ctx = null, master, fxBus, musicBus, noiseBuf, musicOn = false, timer = null, next = 0, step = 0;
    function ensure() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
        fxBus = ctx.createGain(); fxBus.gain.value = fxLevel(); fxBus.connect(master);
        musicBus = ctx.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    // one note: a waveform gliding from f to f2, a quick attack, an exponential fade
    const fxLevel = () => SET.muted ? 0 : 1.1 * SET.sfx / 8, musicLevel = () => SET.muted ? 0 : 0.75 * SET.music / 8;
    function tone(f, dur, type, vol, f2, at = 0, bus = fxBus) {
      const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
    }
    // a burst of filtered noise: thuds, whooshes, the crash
    function noise(dur, vol, freq, freq2, at = 0, q = 0.8) {
      const t = ctx.currentTime + at, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noiseBuf; f.type = 'bandpass'; f.Q.value = q;
      f.frequency.setValueAtTime(freq, t); if (freq2) f.frequency.exponentialRampToValueAtTime(freq2, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(fxBus); src.start(t); src.stop(t + dur + 0.02);
    }
    // Filtered noise with a shaped attack, started at a random spot in the noise and played at a
    // slightly random speed, so no two footsteps sound quite alike. The building block for the
    // ninja's own sounds: grit, thuds, squish, swish. Nothing tonal or high, so it stays quiet and natural.
    function burst({ dur, vol, f, f2, q = 1, type = 'bandpass', at = 0, atk = 0.002 }) {
      if (vol <= 0.0002) return;
      const t = ctx.currentTime + at, src = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noiseBuf; src.playbackRate.value = 0.9 + Math.random() * 0.2;
      fl.type = type; fl.Q.value = q;
      fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(fl); fl.connect(g); g.connect(fxBus);
      src.start(t, Math.random() * Math.max(0, noiseBuf.duration - dur - 0.05)); src.stop(t + dur + 0.02);
    }
    const vary = () => 0.9 + Math.random() * 0.2;
    // What your feet hit, at strength k (a footstep ~0.3, a hard landing 1). Each surface its own sound:
    const SURF = {
      // the ground: packed dirt. A low soft thud under a scatter of tiny grains of grit (the crunch)
      dirt(k) {
        burst({ dur: 0.07 + 0.06 * k, vol: 0.24 * k, type: 'lowpass', f: 380 * vary(), f2: 110, q: 0.7, atk: 0.003 });
        const n = 3 + Math.round(4 * k);
        for (let i = 0; i < n; i++)
          burst({ dur: 0.01 + Math.random() * 0.014, vol: (0.04 + 0.07 * k) * (0.5 + Math.random() * 0.5), f: 1700 + Math.random() * 2600, q: 2.5, at: Math.random() * (0.022 + 0.03 * k) });
      },
      // the words: spongy. A muffled squish that gives slowly, a deep soft press, then a smaller second give
      sponge(k) {
        burst({ dur: 0.12 + 0.1 * k, vol: 0.22 * k, type: 'lowpass', f: 560 * vary(), f2: 100, q: 1.8, atk: 0.016 });
        tone(92 * vary(), 0.13 + 0.07 * k, 'sine', 0.13 * k, 55);
        burst({ dur: 0.09, vol: 0.07 * k, type: 'lowpass', f: 320, f2: 110, q: 1.3, atk: 0.012, at: 0.07 + 0.04 * k });
      },
      // crates, shelves, the attic boards, screenshot frames: a short dry knock on wood
      wood(k) {
        burst({ dur: 0.045 + 0.035 * k, vol: 0.2 * k, f: 820 * vary(), q: 4, atk: 0.001 });
        tone(165 * vary(), 0.08 + 0.06 * k, 'sine', 0.15 * k, 115);
        burst({ dur: 0.018, vol: 0.05 * k, f: 2400, q: 3 });
      },
      // the floating islands: grass brushes first, then the rock under it, with a pebble or two
      rock(k) {
        burst({ dur: 0.06 + 0.04 * k, vol: 0.07 * k, type: 'highpass', f: 3600 * vary(), q: 0.7, atk: 0.005 });
        burst({ dur: 0.06 + 0.06 * k, vol: 0.22 * k, f: 300 * vary(), f2: 150, q: 1.2, atk: 0.002 });
        for (let i = 0; i < Math.round(3 * k); i++)
          burst({ dur: 0.014, vol: 0.05 * k, f: 2000 + Math.random() * 1500, q: 5, at: 0.025 + Math.random() * 0.07 });
      },
      // the race's little ink pads: a tight tap
      pad(k) {
        burst({ dur: 0.035, vol: 0.17 * k, f: 1000 * vary(), q: 2.5, atk: 0.001 });
        tone(135, 0.06, 'sine', 0.1 * k, 95);
      },
    };
    const surf = (s, k) => (SURF[s] || SURF.dirt)(Math.min(1, k));
    const FX = {
      // a jump: the cloth of his gi swishes, and his feet push off whatever he stood on (nothing in mid-air)
      jump: (k = 1, s) => { burst({ dur: 0.12, vol: 0.035 + 0.035 * k, f: 700, f2: 1700, q: 0.9, atk: 0.025 }); if (s) surf(s, 0.28); },
      land: (k = 1, s) => surf(s, 0.4 + 0.6 * k),
      step: (s) => surf(s, 0.26 * vary()),
      ring: (n = 1) => { const b = 660 * Math.pow(1.06, Math.min(5, n)); tone(b, 0.14, 'triangle', 0.09); tone(b * 1.5, 0.22, 'triangle', 0.08, null, 0.07); },
      hit: () => { noise(0.45, 0.35, 1400, 120, 0, 0.6); tone(240, 0.5, 'sawtooth', 0.05, 50); },
      dive: () => { noise(0.5, 0.18, 300, 2400, 0, 1.2); tone(520, 0.4, 'sine', 0.05, 180); },
      warp: () => { noise(0.9, 0.16, 200, 3000, 0, 2); tone(180, 0.9, 'triangle', 0.05, 900); },
      tp: () => burst({ dur: 0.28, vol: 0.13, f: 350, f2: 2000, q: 1, atk: 0.07 }),   // a puff of smoke: whoosh
      click: () => burst({ dur: 0.03, vol: 0.1, f: 900, q: 4, atk: 0.001 }),
      tick: () => burst({ dur: 0.025, vol: 0.12, f: 1300, q: 5, atk: 0.001 }),
      creak: () => { tone(130, 0.35, 'sawtooth', 0.025, 95); tone(150, 0.3, 'sawtooth', 0.02, 110, 0.32); noise(0.25, 0.05, 500, 300, 0.1); },
      toggle: (on) => tone(on ? 520 : 400, 0.09, 'triangle', 0.07, on ? 880 : 260),
    };
    // the music: a gentle loop round C, A minor, F and G: a soft bass on the beat and a triangle
    // arpeggio in eighth notes that wanders a little each time round (so it doesn't drill into you)
    const CHORDS = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]];
    const ARP = [1, 2, 3, 2, 1, 3, 2, 3];
    const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const EIGHTH = 60 / 92 / 2;
    function schedule() {
      while (next < ctx.currentTime + 0.25) {
        const bar = Math.floor(step / 8) % CHORDS.length, i = step % 8, ch = CHORDS[bar], at = next - ctx.currentTime;
        if (i === 0 || i === 4) tone(hz(ch[0]), EIGHTH * 3.6, 'sine', 0.09, null, at, musicBus);
        let m = ch[ARP[i]] + (i >= 4 && Math.random() < 0.35 ? 12 : 0);
        if (Math.random() < 0.12) m = ch[1 + Math.floor(Math.random() * 3)] + 12;   // a little variation
        tone(hz(m), EIGHTH * 1.7, 'triangle', 0.045, null, at, musicBus);
        next += EIGHTH; step++;
      }
    }
    function music(on) {
      if (on === musicOn) return;
      if (on) {
        if (!ensure()) return;
        musicOn = true; next = ctx.currentTime + 0.05; step = 0;
        musicBus.gain.cancelScheduledValues(ctx.currentTime);
        musicBus.gain.setValueAtTime(0.0001, ctx.currentTime); musicBus.gain.exponentialRampToValueAtTime(Math.max(0.001, musicLevel()), ctx.currentTime + 1.2);
        timer = setInterval(schedule, 60); schedule();
      } else {
        musicOn = false; clearInterval(timer); timer = null;
        if (ctx) { musicBus.gain.cancelScheduledValues(ctx.currentTime); musicBus.gain.setValueAtTime(musicBus.gain.value, ctx.currentTime); musicBus.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.3); }
      }
    }
    return {
      fx(name, arg, arg2) { if (!SET.sfx || SET.muted || !FX[name] || !ensure()) return; try { FX[name](arg, arg2); } catch (e) {} },
      music,
      wake() { if (SET.muted) return; if (SET.music) music(true); else if (ctx || SET.sfx) ensure(); },
      // the tab went out of sight / came back: everything holds still and picks up where it was
      sleep(on) { if (!ctx) return; if (on) ctx.suspend(); else if (!SET.muted || musicOn) ctx.resume(); },
      // volumes changed (a slider moved): follow them, starting or stopping the music at 0
      levels() {
        if (ctx) {
          fxBus.gain.setTargetAtTime(fxLevel(), ctx.currentTime, 0.05);
          if (musicOn && SET.music) musicBus.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.08);
        }
        music(SET.music > 0 && !SET.muted);
      },
    };
  })();
  // Quick mute: M, or the speaker in the top bar. Keeps your music / effects levels, just silences
  // them; nudging either level (attic slider or text view) unmutes.
  const muteBtn = document.getElementById('mute-btn');
  function paintMute() {
    muteBtn.classList.toggle('off', !!SET.muted);
    muteBtn.setAttribute('aria-pressed', SET.muted ? 'true' : 'false');
    muteBtn.title = SET.muted ? 'sound off · M to turn on' : 'sound on · M to mute';
  }
  function setMuted(on) {
    if (!!SET.muted === !!on) return;
    SET.muted = !!on; saveSet(); SND.levels(); paintMute();
    if (!on) SND.fx('click');
  }
  paintMute();
  muteBtn.addEventListener('click', e => { e.currentTarget.blur(); setMuted(!SET.muted); });
  // the tab hidden (switched away, phone locked): sound stops; it carries on when you're back
  document.addEventListener('visibilitychange', () => SND.sleep(document.hidden));
  // a little buzz on a phone for the big moments (Android; iPhones ignore it), only with effects on
  const buzz = (ms) => { if (TOUCH && navigator.vibrate && SET.sfx && !SET.muted) try { navigator.vibrate(ms); } catch (e) {} };
  // the first key or tap anywhere wakes the audio (and the music, if it's switched on)
  const wakeAudio = () => { SND.wake(); removeEventListener('pointerdown', wakeAudio, true); removeEventListener('keydown', wakeAudio, true); };
  addEventListener('pointerdown', wakeAudio, true); addEventListener('keydown', wakeAudio, true);

  // No screen shake out in the world (landings, dives and rolls keep the view steady). The only shake
  // is inside the warp tunnel, and the attic's "screen shake" switch turns that off.

  const rnd = (i, salt = 0) => { const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return s - Math.floor(s); };   // steady per-index noise

  // the ninja's jelly body: spring stiffness and damping for squash & stretch, and the squat shape
  const JELLY = { k: 340, c: 13, squatX: 1.28, squatY: 0.64 };
  // Takeoff: start squashed with the body already springing upward, so the spring overshoots into a
  // tall stretch and wobbles out: a crouch-and-spring read with no delay on the jump itself.
  // what you're standing on, for the footstep / landing sound (null in mid-air)
  function surface() {
    if (!me.ground) return null;
    const el = me.on && me.on.el;
    if (!el) return document.body.classList.contains('attic-room') ? 'wood' : 'dirt';   // the floor
    const c = el.classList;
    if (c.contains('word')) return 'sponge';
    if (c.contains('island')) return 'rock';
    if (c.contains('relay-pad')) return 'pad';
    return 'wood';   // crates, shelves, ledges, screenshot frames
  }
  function squishJump(power = 1, from = null) {
    SND.fx('jump', power, from);
    me.sx = 1 + 0.3 * power; me.sy = 1 - 0.3 * power;
    me.svx = -9 * power; me.svy = 13 * power;
    me.landHold = 0;
  }
  // Landing: squash flat by how hard you hit (k 0..1), hold it a moment on big landings, then the
  // spring bounces you back up with a jiggle.
  function squishLand(k) {
    SND.fx('land', k, surface() || 'dirt');
    if (k > 0.6) buzz(Math.round(10 + 20 * k));
    me.sx = 1 + 0.5 * k; me.sy = 1 - 0.42 * k;
    me.svx = 0; me.svy = 0;
    me.landHold = 0.07 * k; me.landX = me.sx; me.landY = me.sy;
  }

  // ---------- vines: soft ropes ----------
  // Each vine is a chain of points (a verlet rope) hanging from a pivot at the top of the room. It
  // sags under gravity, sways in a breeze, gets pushed aside when the ninja brushes through it, and
  // while he swings on it the rope is pinned to his hands, so the part below trails and whips.
  // Leaves ride along the rope, tilting with it and fluttering when it moves.
  // The rope always steps at a fixed 120 Hz (whatever the screen's refresh rate), so it eases back the
  // same way everywhere; damp is per step: about a fifth of its speed is left after a second.
  const ROPE = { hz: 120, seg: 26, g: 1400, damp: 0.9875, iters: 8, wind: 75, carry: 0.3, brush: 22 };
  function makeVine(px, len, i) {
    const n = Math.max(3, Math.round(len / ROPE.seg)), seg = len / n;
    const pts = [];
    for (let k = 0; k <= n; k++) pts.push({ x: 0, y: k * seg, ox: 0, oy: k * seg });   // local to the pivot
    // leaves at uneven gaps, on the left, the right or both sides, each a slightly different size
    const leaves = [];
    let svgLeaves = '';
    for (let j = 0, d = 18 + rnd(i, 14) * 24; d < len; j++, d += 14 + rnd(i * 31 + j, 15) * 38) {
      const r = rnd(i * 31 + j, 16), sides = r < 0.3 ? [-1] : r < 0.6 ? [1] : [-1, 1];
      for (const s of sides) {
        const k = 0.7 + rnd(i * 31 + j, 17 + s) * 0.6, col = rnd(i * 31 + j, 19 + s) < 0.5 ? '#2f8f4e' : '#3fa45c';
        svgLeaves += `<path d="M0 0 q ${(14 * s * k).toFixed(1)} ${(-10 * k).toFixed(1)} ${(22 * s * k).toFixed(1)} ${(2 * k).toFixed(1)} q ${(-10 * s * k).toFixed(1)} ${(8 * k).toFixed(1)} ${(-22 * s * k).toFixed(1)} ${(-2 * k).toFixed(1)}z" fill="${col}"/>`;
        leaves.push({ d, s, phase: rnd(i * 31 + j, 23 + s) * 6.28 });
      }
    }
    const el = deco('vine', px - 10, 0, `<svg width="20" height="${len.toFixed(0)}" overflow="visible"><path class="stem" stroke="#2a6b3a" stroke-width="3" fill="none" stroke-linecap="round"/>${svgLeaves}</svg>`, false);
    const stem = el.querySelector('.stem'), leafEls = [...el.querySelectorAll('path:not(.stem)')];
    const v = { el, px, len, n, seg, pts, leaves, stem, leafEls, phase: rnd(i, 21) * 6.28, held: -1, mheld: -1 };
    drawVine(v, 0);
    return v;
  }
  function stepVine(v, dt, t) {
    const pts = v.pts, n = v.n;
    // a breeze (px/s², stronger toward the free end), different for every vine
    const wind = ROPE.wind * (Math.sin(t * 0.9 + v.phase) + 0.4 * Math.sin(t * 2.3 + v.phase * 1.7));
    for (let k = 1; k <= n; k++) {             // integrate (point 0 is nailed to the pivot)
      const p = pts[k];
      if (k === v.held || k === v.mheld) continue;
      const vx = (p.x - p.ox) * ROPE.damp, vy = (p.y - p.oy) * ROPE.damp;
      p.ox = p.x; p.oy = p.y;
      p.x += vx + wind * (k / n) * dt * dt;
      p.y += vy + ROPE.g * dt * dt;
    }
    // the ninja brushing through the rope carries it along: the touched points take on part of his velocity
    if (v.held < 0 && !busy) {
      const cx = me.x + me.w / 2 - v.px, cy = me.y + me.h / 2;
      for (let k = 1; k <= n; k++) {
        const p = pts[k], dx = p.x - cx, dy = p.y - cy;
        if (dx * dx + dy * dy < ROPE.brush * ROPE.brush) {
          const vx = p.x - p.ox, vy = p.y - p.oy;   // per-step velocities
          p.ox = p.x - (vx + (me.vx * dt - vx) * ROPE.carry);
          p.oy = p.y - (vy + (me.vy * dt * 0.5 - vy) * ROPE.carry);
        }
      }
    }
    if (v.held >= 0) {                         // pinned to the ninja's hands; remembering where it was keeps
      const p = pts[v.held];                   // its velocity real, so letting go doesn't whip the rope
      p.ox = p.x; p.oy = p.y;
      p.x = me.x + me.w / 2 - v.px; p.y = me.y + me.h * SW.hands;
    }
    if (v.mheld >= 0 && monkey && monkey.swing && monkey.swing.v === v) {   // the monkey's hands, too
      const p = pts[v.mheld];
      p.ox = p.x; p.oy = p.y;
      p.x = monkey.x + MK.w / 2 - v.px; p.y = monkey.y + MK.h * MK.hands;
    } else v.mheld = -1;
    // keep each link its length; the pivot (and the held point) don't move, the other end takes it all
    const fixed = (k) => k === 0 || k === v.held || k === v.mheld;
    for (let it = 0; it < ROPE.iters; it++) {
      for (let k = 0; k < n; k++) {
        const a = pts[k], b = pts[k + 1], fa = fixed(k), fb = fixed(k + 1);
        if (fa && fb) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 0.001, diff = (dist - v.seg) / dist;
        const wa = fa ? 0 : fb ? 1 : 0.5, wb = fb ? 0 : fa ? 1 : 0.5;
        a.x += dx * diff * wa; a.y += dy * diff * wa;
        b.x -= dx * diff * wb; b.y -= dy * diff * wb;
      }
    }
  }
  function drawVine(v, t) {
    const pts = v.pts;
    // smooth curve through the points: quadratic segments through the midpoints
    let d = `M${10 + pts[0].x} ${pts[0].y}`;
    for (let k = 1; k < pts.length - 1; k++) {
      const mx = (pts[k].x + pts[k + 1].x) / 2, my = (pts[k].y + pts[k + 1].y) / 2;
      d += ` Q${(10 + pts[k].x).toFixed(1)} ${pts[k].y.toFixed(1)} ${(10 + mx).toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    d += ` L${(10 + last.x).toFixed(1)} ${last.y.toFixed(1)}`;
    v.stem.setAttribute('d', d);
    v.leaves.forEach((lf, j) => {
      const f = Math.min(v.n - 1e-3, lf.d / v.seg), k = Math.floor(f), u = f - k;
      const a = pts[k], b = pts[k + 1];
      const x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u;
      const ang = Math.atan2(b.y - a.y, b.x - a.x) * 57.3 - 90;
      const speed = Math.min(1, Math.hypot(b.x - b.ox, b.y - b.oy) * 0.4);   // flutter more when the rope moves
      const flutter = Math.sin(t * 7 + lf.phase) * (3 + 14 * speed) * lf.s;
      v.leafEls[j].setAttribute('transform', `translate(${(10 + x).toFixed(1)} ${y.toFixed(1)}) rotate(${(ang + flutter).toFixed(1)})`);
    });
  }
  let ropeAcc = 0;
  function updateVines(dt, t) {
    const h = 1 / ROPE.hz;
    ropeAcc = Math.min(ropeAcc + dt, 8 * h);   // after a long pause, don't try to catch up
    while (ropeAcc >= h) { ropeAcc -= h; for (const v of L.vines) stepVine(v, h, t); }
    for (const v of L.vines) drawVine(v, t);
  }

  const ROOM_THEMES = {
    // Crypt Cards: a crumbling dungeon floor, rubble and fallen bricks heaped along the ground
    'crypt-cards': {
      island: 'stone',
      floor(width) {
        for (let i = 0, x = 30; x < width - 60; i++, x += 150 + rnd(i) * 220) {
          const w = 70 + rnd(i, 1) * 80, h = 18 + rnd(i, 2) * 22;
          let stones = '';
          for (let k = 0; k < 7; k++) {   // a heap: bigger stones at the bottom, smaller on top
            const sw = w * (0.22 + rnd(i * 7 + k, 3) * 0.2), sh = sw * (0.55 + rnd(i * 7 + k, 4) * 0.3);
            const sx = rnd(i * 7 + k, 5) * (w - sw), sy = h - sh - (k > 3 ? sh * 0.6 : 0);
            const shade = ['#6b6760', '#57534d', '#7d786f', '#46433e'][k % 4];
            stones += `<rect x="${sx.toFixed(1)}" y="${sy.toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" rx="${(sh * 0.3).toFixed(1)}" fill="${shade}" transform="rotate(${((rnd(i * 7 + k, 6) - 0.5) * 30).toFixed(0)} ${(sx + sw / 2).toFixed(1)} ${(sy + sh / 2).toFixed(1)})"/>`;
          }
          deco('rubble', x, GROUND - h + 4, `<svg width="${w.toFixed(0)}" height="${h.toFixed(0)}" overflow="visible">${stones}</svg>`, true);
        }
        deco('crypt-floor', 0, GROUND - 6, '', false).style.width = width + 'px';
      }
    },
    // BulletIn: a cobblestone street with a lamp post on the right of the front area
    'bulletin': {
      island: 'brick',
      front(picX) {
        const x = picX - 110;
        deco('lamp-glow', x - 130, 330, '', false);
        deco('lamp-pool', x - 90, GROUND - 26, '', false);
        deco('lamp', x, 430, `<svg width="44" height="394" viewBox="0 0 44 394" overflow="visible">
          <path d="M22 70 V384" stroke="#1d1b18" stroke-width="7"/>
          <path d="M8 394 h28 l-4 -14 h-20z" fill="#1d1b18"/>
          <path d="M22 70 q0 -18 -14 -24" stroke="#1d1b18" stroke-width="4" fill="none"/>
          <path d="M2 18 h40 l-6 30 h-28z" fill="#ffe7a8" stroke="#1d1b18" stroke-width="4" stroke-linejoin="round"/>
          <path d="M-2 18 L22 0 L46 18z" fill="#1d1b18"/>
          <circle cx="22" cy="33" r="7" fill="#fff6d8"/>
        </svg>`, true);
      },
      floor(width) { deco('cobbles', 0, GROUND - 14, '', false).style.width = width + 'px'; }
    },
    // Monka Bac: a jungle clearing, with vines hanging over the front area and foliage along the ground
    'monka-bac': {
      island: 'jungle',
      front(picX) {
        // Vines are swingable (see the swing physics below). Every other one hangs low enough
        // (460-600px) to catch from the floor or the description; the rest are shorter.
        for (let i = 0, x = 20; x < picX + 60; i++, x += 90 + rnd(i, 7) * 140) {
          const len = i % 2 ? 460 + rnd(i, 8) * 140 : 160 + rnd(i, 8) * 260;
          L.vines.push(makeVine(x + 10, len, i));
        }
      },
      floor(width) {
        deco('jungle', 0, 0, '', false).style.width = width + 'px';   // the whole room is jungle
        for (let i = 0, x = 0; x < width; i++, x += 46 + rnd(i, 10) * 90) {
          const fern = rnd(i, 11) > 0.55, h = fern ? 40 + rnd(i, 12) * 34 : 18 + rnd(i, 13) * 16;
          const g = ['#1f7a3e', '#2f9a4f', '#46b45f', '#17663a'][i % 4];
          const blades = fern
            ? [-50, -25, 0, 25, 50].map(a => `<path d="M30 ${h} q ${a * 0.3} ${-h * 0.6} ${a * 0.55} ${-h}" stroke="${g}" stroke-width="7" stroke-linecap="round" fill="none"/>`).join('')
            : [-14, -6, 2, 10, 16].map(a => `<path d="M30 ${h} l ${a * 0.8} ${-h * (0.6 + Math.abs(a) / 40)}" stroke="${g}" stroke-width="3" stroke-linecap="round"/>`).join('');
          deco('foliage', x, GROUND - h + 6, `<svg width="60" height="${h.toFixed(0)}" overflow="visible">${blades}</svg>`, true);
        }
      }
    }
  };

  // ---------- a project room ----------
  function buildRoom(p) {
    const theme = ROOM_THEMES[p.slug] || {};

    // front: the project's painting (jump in to play) with a big outlined PLAY over it, then the door back to the hub
    let doorX = 40;
    if (p.url) {
      const pw = p.portrait ? 160 : 250, ph = p.portrait ? 250 : 190;
      painting(p, 40, pw, ph);
      const word = text({ x: 0, y: 740 - ph - 132, size: 96, cls: 'outline', text: (p.verb || 'visit').toUpperCase() });
      word.style.left = Math.max(8, 40 + pw / 2 - word.offsetWidth / 2) + 'px';
      doorX = Math.max(40 + pw + 150, word.offsetLeft + word.offsetWidth + 110);   // a clear gap between the painting and the door
    }
    // back to the hub, stepping out of this project's own "info" door up on its island
    door({ x: doorX, label: 'all projects', go: () => { exitTo = p.slug; location.hash = '#/'; } });
    const spawnX = doorX + 96;
    capPickup(p, doorX + 120);   // the graduation cap: the technical version
    const tx = doorX + 200;

    // tags, then the project name, stacked above the description (whose last line sits near the floor)
    // on a narrow screen (a phone held upright, ~600px of the world across) the name and description
    // shrink to fit across the view, so you can read them without walking back and forth
    const narrow = innerWidth / scale < 1000;
    const RAISE = 80;   // lifts the name, description and screenshots so the room sits nearer the middle of the screen
    const desc = text({ x: tx, bottom: 762 - RAISE, w: narrow ? 500 : 700, size: narrow ? 25 : 27, lh: 2.3, cls: 'para', text: p.blurb });
    const title = text({ x: tx, y: 0, size: narrow ? 78 : 110, cls: 'display', color: p.color, text: p.title });
    L.jumpTo = { here: title.querySelector('.word') };   // the top-left title's project name teleports you onto it
    title.style.top = (desc.offsetTop - title.offsetHeight - 4) + 'px';
    text({ x: tx + 2, y: title.offsetTop - 26, size: 17, cls: 'mono', text: [p.year, ...(p.tags || [])].join(' · ') });

    // Screenshots are solid blocks (stand on top, cling to the sides). They hang high enough
    // that you can always walk underneath, and the gaps between them are wall-jump shafts.
    const picX = Math.max(right(desc), right(title)) + 140;
    if (theme.front) theme.front(picX);
    const main = p.portrait ? { w: 210, h: 420, y: 300 - RAISE } : { w: 440, h: 254, y: 470 - RAISE };
    text({ x: picX, y: main.y - 30, size: 15, cls: 'mono ghost', solid: false, text: 'screenshot ↓' });
    text({ x: picX - 250, y: 250 - RAISE, size: 13, cls: 'mono ghost', solid: false, text: 'hold → into a screenshot to cling, ↑ to leap off' });
    const img = pic({ x: picX, y: main.y, w: main.w, h: main.h, src: p.image, deal: p.deal, color: p.color, alt: p.title, cls: 'solid' });

    let end = right(img);
    (p.shots || []).forEach((s, i) => {
      const w = s.portrait ? 150 : 340, h = s.portrait ? 290 : 212;
      const top = (i % 2 ? 360 : 460) - RAISE;
      const sx = end + 120;
      text({ x: sx, y: top - 28, size: 13, cls: 'mono ghost', solid: false, text: s.cap });
      pic({ x: sx, y: top, w, h, src: s.src, color: p.color, alt: s.cap, cls: 'solid' });
      end = sx + w;
    });
    L.width = Math.max(end + 260, 2400);   // load() never makes a level narrower than 2400; scenery must reach the end
    if (theme.floor) theme.floor(L.width);
    L.label = `${p.title}  ·  ${p.url ? 'jump into the painting to ' + (p.verb || 'visit') : 'back door is on the left'}`
      + (TECH[p.slug] ? '  ·  put on the cap for the tech version' : '');
    // narrow screen: start where the camera frames the painting, its PLAY and the door from the left edge
    if (narrow) return Math.min(spawnX, 20 + (innerWidth / scale) * CAM_LEAD - me.w / 2 - CAM_LOOK);
    return spawnX;
  }

  // ---------- a live baccarat deal (Monka Bac's painting and screenshot) ----------
  // A 440×254 felt table scaled to fit its frame. Four cards slide out of the shoe face down
  // (Player, Banker, Player, Banker), flip one by one, and one side always shows a natural 8.
  const BAC = { w: 440, h: 254, cw: 58, ch: 82, y: 78, slots: { p: [56, 124], b: [256, 324] }, shoe: [372, 12] };
  let dealGen = 0;
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  function dealTable(box, w, h) {
    const felt = mk('div', 'bac', box);
    const st = mk('div', 'bac-stage', felt);
    st.style.transform = `translate(-50%, -50%) scale(${Math.min(w / BAC.w, h / BAC.h)})`;
    for (const k of ['p', 'b']) {
      const s = mk('div', 'bac-side ' + k, st);
      mk('span', 'bac-lbl', s).textContent = k === 'p' ? 'PLAYER' : 'BANKER';
      mk('span', 'bac-total', s).textContent = '–';
    }
    mk('div', 'bac-line', st);
    const shoe = mk('div', 'bac-shoe', st); mk('i', '', shoe);
    mk('div', 'bac-result', st);
  }
  // card values: A=1, 2–9, 10/J/Q/K=0
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const val = (r) => { const i = RANKS.indexOf(r); return i < 9 ? i + 1 : 0; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  function handTotaling(t) {        // two cards whose total (mod 10) is t
    const a = pick(RANKS);
    const need = ((t - val(a)) % 10 + 10) % 10;
    return [a, pick(RANKS.filter(r => val(r) === need))];
  }
  function card(st, rank) {
    const suit = pick(['♥', '♦', '♠', '♣']), red = suit === '♥' || suit === '♦';
    const c = mk('div', 'bc' + (red ? ' red' : ''), st);
    const inner = mk('div', 'bc-in', c);
    const f = mk('div', 'bc-front', inner);
    mk('b', 'tl', f).innerHTML = `${rank}<br>${suit}`;
    mk('b', 'mid', f).textContent = suit;
    mk('b', 'br', f).innerHTML = `${rank}<br>${suit}`;
    mk('div', 'bc-back', inner);
    c.style.transform = `translate(${BAC.shoe[0]}px, ${BAC.shoe[1]}px) rotate(-80deg) scale(.7)`;
    return c;
  }
  async function runDeal(st, gen) {
    const live = () => gen === dealGen && st.isConnected;
    const side = { p: st.querySelector('.bac-side.p'), b: st.querySelector('.bac-side.b') };
    const result = st.querySelector('.bac-result');
    await wait(400 + Math.random() * 500);
    while (live()) {
      // one side gets a natural 8; the other gets 0–7, so the 8 always wins
      const win = Math.random() < 0.5 ? 'p' : 'b', lose = win === 'p' ? 'b' : 'p';
      const hands = { [win]: handTotaling(8), [lose]: handTotaling(Math.floor(Math.random() * 8)) };
      const cards = [];
      for (const k of ['p', 'b']) { side[k].querySelector('.bac-total').textContent = '–'; side[k].classList.remove('win', 'lose'); }
      result.classList.remove('on');
      // deal face down: P, B, P, B
      for (const [k, i] of [['p', 0], ['b', 0], ['p', 1], ['b', 1]]) {
        const c = card(st, hands[k][i]);
        cards.push({ c, k, r: hands[k][i] });
        c.getBoundingClientRect();                 // commit the start position so the slide animates
        c.style.transform = `translate(${BAC.slots[k][i]}px, ${BAC.y + i * 4}px) rotate(${(Math.random() * 6 - 3).toFixed(1)}deg)`;
        await wait(300); if (!live()) return;
      }
      await wait(350); if (!live()) return;
      // flip: player's two, then banker's two, the total ticking up as each one turns
      for (const k of ['p', 'b']) {
        let tot = 0;
        for (const cd of cards.filter(x => x.k === k)) {
          cd.c.classList.add('up');
          tot = (tot + val(cd.r)) % 10;
          await wait(260); if (!live()) return;
          side[k].querySelector('.bac-total').textContent = tot;
          await wait(160); if (!live()) return;
        }
        await wait(200);
      }
      side[win].classList.add('win'); side[lose].classList.add('lose');
      cards.forEach(cd => cd.c.classList.toggle('dim', cd.k === lose));
      result.textContent = (win === 'p' ? 'PLAYER' : 'BANKER') + ' WINS · NATURAL 8';
      result.classList.add('on');
      await wait(2000); if (!live()) return;
      // sweep the cards off the felt
      cards.forEach((cd, i) => setTimeout(() => cd.c.classList.add('gone'), i * 60));
      result.classList.remove('on');
      await wait(650);
      cards.forEach(cd => cd.c.remove());
      await wait(300);
    }
  }
  function startDeals() {
    const gen = ++dealGen;
    world.querySelectorAll('.bac-stage').forEach(st => runDeal(st, gen));
  }

  // ---------- the mascot: Monka Bac's monkey, who keeps his distance ----------
  // He likes to stay about `pref` away from you: closer than `near` and he flees (jumping away, and
  // leaping over your head if you catch him); a bit close and he backs off; too far and he follows.
  // He uses the same platforms you do (words, the sides and tops of screenshots) and he loves the
  // vines: he leaps for one in reach, climbs up a little, swings for fun, then flings himself off the
  // way he wants to go.
  // His speeds are shares of your top speed (P.max), so he keeps pace however the ninja is tuned:
  // flat out he's a touch faster than your run (sprint, double-tap, to catch him).
  const MK = { w: 44, h: 50, img: 64, run: P.max * 1.12, walk: P.max * 0.25, acc: 2800, jump: 930, climb: P.max * 0.95,
               // crawling round things: speed (share of his run / walk pace), the chance he grabs an
               // underside he jumps into (scared / calm), and how often he lets go of a ceiling when calm
               crawl: 0.85, stickScared: 0.8, stickCalm: 0.45, dropRate: 0.35, ceilReach: 270,
               scare: 150, near: 200, pref: 330, band: 90,
               vineReach: 260, hands: 0.25, pump: 760, swingAmp: 0.8, fling: 820 };
  let monkey = null;
  function spawnMonkey(src, x) {
    monkey = null;
    if (!src) return;
    const el = mk('div', 'monkey', world);
    const im = mk('img', '', el); im.src = src; im.alt = ''; im.draggable = false;
    mk('div', 'bang', el).textContent = '!';
    monkey = { el, x, y: GROUND - MK.h, vx: 0, vy: 0, ground: true, on: null, face: -1, drop: 0, wall: 0,
               wander: 0, think: 0, cd: 0, dodge: 0, scared: false, t: 0, sx: 1, sy: 1, swing: null, vineCd: 0, crawl: null };
  }
  function monkeyJump(m, dir, k = 1) {
    m.crawl = null;
    m.vy = -MK.jump * k; m.vx = dir * MK.run; m.ground = false; m.on = null;
    m.sx = 0.75; m.sy = 1.3;
  }
  function updateMonkey(dt) {
    const m = monkey, W = L.width;
    m.t += dt; m.cd -= dt; m.drop -= dt; m.think -= dt; m.dodge -= dt; m.vineCd -= dt;
    // where is he relative to you? (the room loops, so take the short way round)
    const dx = ((((m.x + MK.w / 2) - (me.x + me.w / 2)) % W) + W * 1.5) % W - W / 2;
    const dy = (m.y + MK.h) - (me.y + me.h);
    const dist = Math.hypot(dx, dy * 0.8);
    const busyNow = busy || dive;

    let dir = 0, top = MK.walk;
    const away = dx >= 0 ? 1 : -1;   // the direction away from you
    const hd = Math.abs(dx);   // his preferred distance is measured sideways (height doesn't count)
    if (m.swing) { monkeySwing(m, dt, dist, hd, away, busyNow); return; }
    if (m.dodge > 0) { dir = m.face; top = MK.run; }
    else if (!busyNow && dist < MK.near) {
      // too close: flee
      if (!m.scared) { m.scared = true; m.el.classList.remove('alert'); void m.el.offsetWidth; m.el.classList.add('alert'); }
      dir = away; top = MK.run;
      // caught? leap over your head and run the other way
      if (Math.abs(dx) < 30 && Math.abs(dy) < 40 && m.cd <= 0) {
        m.dodge = 0.55; m.cd = 0.8; m.face = -dir; monkeyJump(m, -dir, 1.15); dir = -dir;
        secret('monkey');   // you caught up with the monkey
      } else if (m.ground && m.cd <= 0) {
        // a screenshot ahead within a jump? leap at its side and climb it
        const wall = solids.find(s => {
          const gap = dir > 0 ? s.x - (m.x + MK.w) : m.x - (s.x + s.w);
          return gap > 20 && gap < 200 && s.y + s.h > m.y - 150 && s.y < m.y + MK.h;
        });
        if (wall) { monkeyJump(m, dir, 1); m.cd = 0.6; }
        else if (dist < MK.scare || Math.random() < dt * 1.6) {
          // you're close (or he's just jumpy): hop away, or drop through the word he's on
          if (m.on && !m.on.solid && dy < -60 && Math.random() < 0.4) { m.drop = 0.25; m.y += 2; m.ground = false; }
          else monkeyJump(m, dir, 0.75 + Math.random() * 0.35);
          m.cd = 0.35 + Math.random() * 0.5;
        }
      }
    } else if (!busyNow && hd < MK.pref - MK.band) {
      m.scared = false; dir = away; top = MK.walk * 1.7;            // a bit close: back off
    } else if (!busyNow && hd > MK.pref + MK.band) {
      m.scared = false; dir = -away; top = hd > MK.pref * 2.2 ? MK.run : MK.walk * 1.9;   // too far: follow
    } else {
      m.scared = false;
      // a comfortable distance: hang about facing you, shuffle a little, hop now and then
      if (m.think <= 0) { m.wander = pick([-1, 0, 0, 0, 1]); m.think = 0.8 + Math.random() * 2.2; }
      dir = m.wander;
      if (!dir && m.ground) m.face = -away;
      if (m.ground && dir && m.cd <= 0 && Math.random() < dt * 0.35) { monkeyJump(m, dir, 0.85); m.cd = 1.2; }
    }
    if (m.crawl) { monkeyCrawl(m, dt, dir, top, dist); return; }
    // scared on the ground with an underside (a word or a screenshot) right above him? jump up and grab it
    if (m.ground && m.scared && m.cd <= 0 && Math.random() < dt * 2.5) {
      const cx = m.x + MK.w / 2;
      const ceil = platforms.filter(p => p !== m.on && cx > p.x + 10 && cx < p.x + p.w - 10)
        .map(p => ({ p, b: crawlRect(p).y + crawlRect(p).h }))
        .filter(o => o.b < m.y - 30 && o.b > m.y - MK.ceilReach).sort((a, b) => b.b - a.b)[0];
      if (ceil) {
        m.vy = -Math.sqrt(2 * P.g * (m.y - ceil.b + 30)); m.vx = dir * 60; m.ground = false; m.on = null;
        m.cd = 0.5; m.sx = 0.75; m.sy = 1.3; m.wantStick = true;
      }
    }
    // walking off the end of a word or a screenshot while fleeing (or just now and then): don't fall,
    // swing round the corner and carry on down its side / along its underside
    if (m.ground && m.on && dir && (m.scared ? Math.random() < 0.85 : Math.random() < 0.4) && !m.edgeNo) {
      const r = crawlRect(m.on), cx = m.x + MK.w / 2;
      if (dir > 0 && cx > r.x + r.w - 4) { startCrawl(m, m.on, r.w + 1, 1); monkeyCrawl(m, dt, dir, top, dist); return; }
      if (dir < 0 && cx < r.x + 4) { startCrawl(m, m.on, 2 * r.w + 2 * r.h - 1, -1); monkeyCrawl(m, dt, dir, top, dist); return; }
    }
    // he loves the vines: one in reach (and, if he's going somewhere, roughly that way)? leap for it
    if (m.ground && m.cd <= 0 && m.vineCd <= 0 && !busyNow && L.vines.length) {
      const v = monkeyVine(m, dir);
      if (v && Math.random() < dt * (dist < MK.near ? 5 : 1.6)) { monkeyLeap(m, v); dir = 0; }
    }

    // run (or climb, if he's on the side of a screenshot facing it)
    const climbing = m.wall !== 0 && dir === m.wall && !m.ground;
    if (climbing) {
      m.vx = 0; m.vy = -MK.climb; m.face = m.wall;
    } else if (dir) {
      m.vx = clamp(m.vx + dir * MK.acc * dt, -Math.max(top, Math.abs(m.vx) - 900 * dt), Math.max(top, Math.abs(m.vx) - 900 * dt));
      m.face = dir;
    } else if (m.ground) {
      const f = MK.acc * dt; m.vx = Math.abs(m.vx) <= f ? 0 : m.vx - Math.sign(m.vx) * f;
    }
    if (!climbing) m.vy = Math.min(m.vy + P.g * dt, P.fall);

    m.x += m.vx * dt;
    if (m.x < 0) m.x += W; else if (m.x >= W) m.x -= W;
    const prevX = m.x - m.vx * dt;
    for (const s of solids) {
      if (m.y + MK.h > s.y + 1 && m.y < s.y + s.h - 1 && m.x + MK.w > s.x && m.x < s.x + s.w) {
        m.x = prevX + MK.w <= s.x + 1 ? s.x - MK.w : prevX >= s.x + s.w - 1 ? s.x + s.w
            : (m.x + MK.w / 2 < s.x + s.w / 2 ? s.x - MK.w : s.x + s.w);
        m.vx = 0;
      }
    }

    const prevBottom = m.y + MK.h, prevTop = m.y;
    m.y += m.vy * dt;
    if (m.vy < 0) for (const s of platforms) {
      const r = crawlRect(s), bot = r.y + r.h;
      if (!(m.x + MK.w > r.x + 2 && m.x < r.x + r.w - 2 && prevTop >= bot - 0.5 && m.y < bot)) continue;
      // head into an underside: grab on and hang upside down (usually), or bonk off a screenshot
      if (!m.edgeNo && (m.wantStick || Math.random() < (m.scared ? MK.stickScared : MK.stickCalm))) {
        m.wantStick = false;
        const cx = clamp(m.x + MK.w / 2, r.x + 1, r.x + r.w - 1);
        startCrawl(m, s, 2 * r.w + r.h - (cx - r.x), 0);
        drawMonkey(m, dt, false);
        return;
      }
      if (s.solid) { m.y = bot; m.vy = 0; }
    }
    const was = m.ground, impact = m.vy;
    m.ground = false; m.on = null;
    if (m.y + MK.h >= GROUND) { m.y = GROUND - MK.h; m.vy = 0; m.ground = true; }
    else if (m.vy >= 0) {
      let best = null;
      for (const p of platforms) {
        if (m.drop > 0 && !p.solid) continue;
        if (m.x + MK.w > p.x + 3 && m.x < p.x + p.w - 3 && prevBottom <= p.y + 0.5 && m.y + MK.h >= p.y && (!best || p.y < best.y)) best = p;
      }
      if (best) { m.y = best.y - MK.h; m.vy = 0; m.ground = true; m.on = best; }
    }
    if (m.ground && !was && impact > 400) { m.sx = 1.25; m.sy = 0.8; }
    if (!m.ground) monkeyGrab(m);

    // pressed against a screenshot's side?
    m.wall = 0;
    if (!m.ground) for (const s of solids) {
      if (m.y + MK.h > s.y + 2 && m.y < s.y + s.h - 2) {
        if (Math.abs(m.x + MK.w - s.x) < 1.5) m.wall = 1;
        else if (Math.abs(m.x - (s.x + s.w)) < 1.5) m.wall = -1;
      }
    }
    // when he climbs past the top edge, give him a hop up and over onto it
    if (climbing && m.wall === 0) { m.vy = -360; m.vx = dir * 160; }
    // in the air against a screenshot's side: grab on and crawl (up and over, or down and under)
    if (m.wall && !m.ground && !m.swing && !m.edgeNo) {
      const s = solids.find(s => m.y + MK.h > s.y + 2 && m.y < s.y + s.h - 2 &&
        (m.wall > 0 ? Math.abs(m.x + MK.w - s.x) < 1.5 : Math.abs(m.x - (s.x + s.w)) < 1.5));
      if (s) {
        const r = crawlRect(s), fy = clamp(m.y + MK.h * 0.5, r.y + 1, r.y + r.h - 1);
        // his wall is on his right (m.wall 1): he's on the rect's left side; on his left: its right side
        startCrawl(m, s, m.wall > 0 ? 2 * r.w + r.h + (r.y + r.h - fy) : r.w + (fy - r.y), 0);
        drawMonkey(m, dt, false);
        return;
      }
    }

    drawMonkey(m, dt, climbing);
  }
  // draw: a scamper bob when running, a shimmy when climbing, stretch in the air, lean along a vine
  function drawMonkey(m, dt, climbing) {
    const r = Math.min(1, dt * 12);
    m.sx += (1 - m.sx) * r; m.sy += (1 - m.sy) * r;
    const moving = m.ground && Math.abs(m.vx) > 20;
    const ph = m.t * (Math.abs(m.vx) > 150 ? 22 : 11);
    const bob = moving ? -Math.abs(Math.sin(ph)) * 5 : 0;
    let tilt = moving ? Math.sin(ph) * 6 : !m.ground ? clamp(m.vx / MK.run, -1, 1) * 12 : 0;
    if (climbing || (m.wall && !m.ground)) tilt = -m.wall * 14 + Math.sin(m.t * 26) * 5;
    if (m.swing) tilt = -m.swing.th * 57.3 * 0.8;
    const ox = (MK.img - MK.w) / 2, oy = MK.img - MK.h;
    if (m.crawl) {   // crawling round something: turned so his feet are on its surface, a scuttle in his step
      const cm = Math.abs(m.crawl.c) > 0;
      tilt = m.crawl.ang + (cm ? Math.sin(m.t * 24) * 5 : 0);
    }
    m.el.style.transform = `translate(${m.x - ox}px, ${m.y - oy + (m.crawl ? 0 : bob)}px) rotate(${tilt.toFixed(1)}deg) scale(${(m.face * m.sx).toFixed(3)}, ${m.sy.toFixed(3)})`;
    m.el.classList.toggle('flee', m.scared);
    m.el.classList.toggle('swinging', !!m.swing);
  }

  // ---- the monkey crawling round things ----
  // He can go all the way round any word or screenshot: along its top, down its sides, upside down
  // along its underside, and round the corners. His place is a distance `p` round its outline,
  // clockwise from the top-left corner: top (→), right side (↓), underside (←), left side (↑).
  // (A word's box runs well below its letters, so its underside is drawn up to the letters.)
  const crawlRect = (s) => ({ x: s.x, y: s.y, w: s.w, h: s.solid ? s.h : Math.max(8, s.h * 0.6) });
  function crawlAt(r, p) {
    const W2 = r.w, H2 = r.h, P2 = 2 * W2 + 2 * H2;
    p = ((p % P2) + P2) % P2;
    if (p < W2) return { x: r.x + p, y: r.y, ang: 0, seg: 0 };
    if (p < W2 + H2) return { x: r.x + W2, y: r.y + (p - W2), ang: 90, seg: 1 };
    if (p < 2 * W2 + H2) return { x: r.x + W2 - (p - W2 - H2), y: r.y + H2, ang: 180, seg: 2 };
    return { x: r.x, y: r.y + H2 - (p - 2 * W2 - H2), ang: 270, seg: 3 };
  }
  function startCrawl(m, s, p, c) {
    m.crawl = { s, p, c, t: 0, ang: 0 };
    m.ground = false; m.on = null; m.vx = m.vy = 0; m.swing = null; m.wall = 0;
    placeCrawl(m);
  }
  function placeCrawl(m) {
    const k = m.crawl, at = crawlAt(crawlRect(k.s), k.p);
    // ease the turn round a corner instead of snapping
    let d = at.ang - k.ang; d = ((d + 540) % 360) - 180;
    k.ang += d * 0.35; k.seg = at.seg;
    m.x = at.x - MK.w / 2; m.y = at.y - MK.h;   // his feet (the bottom middle of his box) on the surface
  }
  function leaveCrawl(m, vx, vy) {
    m.crawl = null; m.vx = vx; m.vy = vy; m.ground = false; m.on = null; m.cd = 0.35; m.sx = 0.8; m.sy = 1.25;
    m.edgeNo = 0.4;   // don't grab the same edge again straight away
    setTimeout(() => { m.edgeNo = 0; }, 400);
  }
  function monkeyCrawl(m, dt, dir, top, dist) {
    const k = m.crawl, r = crawlRect(k.s), seg = crawlAt(r, k.p).seg;
    k.t += dt;
    // Which way round to go, for the way he wants to head (dir: -1 left, 1 right):
    //  - along the top or the underside: just that way;
    //  - on a side, heading away from it: down it (then off the bottom corner, carrying on);
    //  - on a side, heading across it: up it and over the top.
    let c = 0;
    if (dir) c = seg === 0 ? dir : seg === 2 ? -dir : seg === 1 ? (dir > 0 ? 1 : -1) : (dir < 0 ? -1 : 1);
    // hanging under something calmly? now and then he lets go and drops; idle on a side a while, the same
    if (seg === 2 && !m.scared && k.t > 1.2 && Math.random() < dt * MK.dropRate) return leaveCrawl(m, c * 60, 0);
    if (seg !== 0 && !dir && k.t > 4 && Math.random() < dt * 0.5) return leaveCrawl(m, 0, 0);
    k.c = c;
    if (c) m.face = c;
    const before = k.p;
    k.p += c * top * MK.crawl * dt;
    const at = crawlAt(r, k.p);
    // back on top: walk normally again
    if (at.seg === 0 && seg !== 0) {
      m.crawl = null; m.ground = true; m.on = k.s; m.x = at.x - MK.w / 2; m.y = r.y - MK.h; m.vy = 0; m.vx = c * top * 0.6;
      m.edgeNo = 1; setTimeout(() => { m.edgeNo = 0; }, 700);   // and don't go straight back over the edge
      drawMonkey(m, dt, false);
      return;
    }
    // round a bottom corner, between a side and the underside, still heading somewhere: let go there
    // and carry on through the air that way (rather than doubling back along the other face)
    if (dir && at.seg !== seg && (at.seg === 2 || seg === 2)) {
      k.p = before; placeCrawl(m);
      return leaveCrawl(m, dir * top * 0.8, 0);
    }
    placeCrawl(m);
    drawMonkey(m, dt, false);
  }

  // ---- the monkey on the vines ----
  const mHands = (m) => [m.x + MK.w / 2, m.y + MK.h * MK.hands];
  // a vine he can reach with a jump: its tip within vineReach sideways and not too high above him,
  // not one you're swinging on; if he's heading somewhere, one that way (or right above him)
  function monkeyVine(m, dir) {
    const [hx, hy] = mHands(m);
    let best = null, bd = 1e9;
    for (const v of L.vines) {
      if (v.held >= 0) continue;
      const tip = v.pts[v.n], tx = v.px + tip.x, ty = tip.y, d = tx - hx;
      if (Math.abs(d) > MK.vineReach || ty < hy - 330 || ty > hy + 20) continue;
      if (dir && Math.sign(d) !== dir && Math.abs(d) > 60) continue;
      if (Math.abs(d) < bd) { bd = Math.abs(d); best = v; }
    }
    return best;
  }
  // jump so his hands arrive at the vine's tip at the top of the arc
  function monkeyLeap(m, v) {
    const [hx, hy] = mHands(m), tip = v.pts[v.n];
    const rise = Math.max(40, hy - tip.y + 25), vy = Math.min(1300, Math.sqrt(2 * P.g * rise));
    m.vy = -vy; m.vx = clamp((v.px + tip.x - hx) / (vy / P.g), -520, 520);
    m.ground = false; m.on = null; m.cd = 0.6;
    m.sx = 0.75; m.sy = 1.3; m.face = Math.sign(m.vx) || m.face;
  }
  // in the air and touching a rope: catch it, keeping his speed as swing speed
  function monkeyGrab(m) {
    if (m.vineCd > 0 || m.swing) return;
    const [hx, hy] = mHands(m);
    for (const v of L.vines) {
      if (v.held >= 0) continue;
      const lx = hx - v.px;
      let hit = false;
      for (let k = 1; k <= v.n && !hit; k++) {
        const a = v.pts[k - 1], b = v.pts[k], ex = b.x - a.x, ey = b.y - a.y;
        const u = clamp(((lx - a.x) * ex + (hy - a.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
        const qx = lx - (a.x + ex * u), qy = hy - (a.y + ey * u);
        hit = qx * qx + qy * qy < 24 * 24 && hy > 40;
      }
      if (!hit) continue;
      const len = Math.hypot(lx, hy), th = Math.atan2(lx, hy);
      const dirn = Math.abs(m.vx) > 30 ? Math.sign(m.vx) : (m.face || 1);
      m.swing = { v, len, th, om: dirn * Math.hypot(m.vx, m.vy) * 0.8 / len, t: 0,
                  stay: 1.8 + Math.random() * 3.5, climbTo: len * (0.55 + Math.random() * 0.3) };
      v.mheld = clamp(Math.round(len / v.seg), 1, v.n);
      m.ground = false; m.on = null; m.scared = false;
      return;
    }
  }
  // swinging: climb up a little, pump to keep a happy swing, then let go heading the way he wants
  function monkeySwing(m, dt, dist, hd, away, busyNow) {
    const s = m.swing;
    s.t += dt;
    if (s.len > s.climbTo) s.len = Math.max(s.climbTo, s.len - 110 * dt);
    const pump = Math.abs(s.th) < MK.swingAmp ? (Math.sign(s.om) || 1) * MK.pump : 0;
    const alpha = -(P.g / s.len) * Math.sin(s.th) + pump * Math.cos(s.th) / s.len;
    s.om = (s.om + alpha * dt) * (1 - 0.3 * dt);
    s.th = clamp(s.th + s.om * dt, -2, 2);
    m.x = s.v.px + s.len * Math.sin(s.th) - MK.w / 2;
    m.y = s.len * Math.cos(s.th) - MK.h * MK.hands;
    const vt = s.om * s.len;
    m.vx = vt * Math.cos(s.th); m.vy = -vt * Math.sin(s.th);
    if (Math.abs(m.vx) > 30) m.face = Math.sign(m.vx);
    // where does he want to go? away if you're close, toward you if you're far, else anywhere
    const want = busyNow ? 0 : hd < MK.pref - MK.band ? away : hd > MK.pref + MK.band ? -away : 0;
    // restless: had his fun, or you came close, or you've wandered far off and he wants to follow
    const restless = s.t > s.stay || (dist < MK.near && s.t > 0.4) || (hd > MK.pref * 1.8 && s.t > 1.2);
    const heading = Math.sign(m.vx);
    const goodMoment = Math.abs(s.th) > 0.3 && heading === (want || heading) && Math.sign(s.th) === heading;
    if (restless && goodMoment && s.t > 0.6) {
      m.swing = null; s.v.mheld = -1; m.vineCd = 0.9;
      m.vy -= 300; m.vx *= 1.1;
      const sp = Math.hypot(m.vx, m.vy);
      if (sp > MK.fling) { m.vx *= MK.fling / sp; m.vy *= MK.fling / sp; }
      m.sx = 0.75; m.sy = 1.3; m.cd = 0.4;
    }
    drawMonkey(m, dt, false);
  }

  // ---------- walkers: the project's own characters pacing the floor ----------
  // Each one walks a stretch of floor, stops to look around, sometimes hops, then turns back.
  // They live on `world` (not the looped level layer) so they aren't cloned into the side copies.
  const WALK = { size: 56, speed: [38, 70], pause: [0.6, 2.4], leg: [160, 520], hop: 0.18 };
  const rand = (a, b) => a + Math.random() * (b - a);
  let walkers = [];
  function spawnWalkers(srcs) {
    walkers = [];
    if (!srcs || !srcs.length) return;
    const lo = 260, hi = L.width - 120, span = (hi - lo) / srcs.length;
    srcs.forEach((src, i) => {
      const el = mk('div', 'walker', world);
      const im = mk('img', '', el); im.src = src; im.alt = ''; im.draggable = false;
      walkers.push({ el, x: lo + span * (i + Math.random() * 0.6), y: 0, vy: 0, face: Math.random() < 0.5 ? -1 : 1,
                     speed: rand(...WALK.speed), left: rand(...WALK.leg), wait: rand(0, 1.5), t: Math.random() * 9, lo, hi });
    });
  }
  function updateWalkers(dt) {
    for (const w of walkers) {
      w.t += dt;
      if (w.wait > 0) {
        w.wait -= dt;
        if (w.wait <= 0) {            // done resting: pick a new direction and distance
          if (Math.random() < 0.6) w.face = -w.face;
          w.left = rand(...WALK.leg);
        }
      } else {
        const d = w.speed * dt;
        w.x += w.face * d; w.left -= d;
        if (w.x < w.lo || w.x > w.hi) { w.x = clamp(w.x, w.lo, w.hi); w.face = -w.face; }
        if (w.left <= 0) {
          w.wait = rand(...WALK.pause);
          if (w.y === 0 && Math.random() < WALK.hop) w.vy = -420;     // a happy little hop
        }
      }
      if (w.vy || w.y < 0) {
        w.vy += P.g * dt; w.y += w.vy * dt;
        if (w.y >= 0) { w.y = 0; w.vy = 0; }
      }
      // step bob while walking, a slow breathe while standing
      const walking = w.wait <= 0;
      const bob = walking ? -Math.abs(Math.sin(w.t * w.speed / 9)) * 4 : 0;
      const tilt = walking ? Math.sin(w.t * w.speed / 9) * 5 : 0;
      const breathe = walking ? 1 : 1 + Math.sin(w.t * 3) * 0.025;
      w.el.style.transform = `translate(${w.x - WALK.size / 2}px, ${GROUND - WALK.size + w.y + bob}px) rotate(${tilt}deg) scale(${w.face}, ${breathe})`;
    }
  }

  // ---------- loading / routing ----------
  const currentProject = () => {
    const m = location.hash.match(/^#\/p\/([\w-]+)/);
    return m ? S.projects.find(p => p.slug === m[1]) : null;
  };

  function load() {
    const p = currentProject();
    document.documentElement.style.setProperty('--accent', p ? p.color : S.accent);
    resize();   // the scale first: the hub picks where you start from how much of the world fits
    world.innerHTML = '';
    dive = null; leaving = false;
    viewport.classList.remove('blur');
    root = mk('div', 'layer', world);
    L = { doors: [], art: new Map(), vines: [], bobs: [], width: 2000, near: null, label: '', attic: null };
    climb = null; L.sliders = null; L.shakeBtn = null;
    me.swing = null; me.vineCd = 0; emerge = null; warpIn = null; warpOut = null; portalOut = null;
    endRace();

    const tech = !!(p && isTech() && TECH[p.slug]);
    const attic = inAttic();
    document.body.classList.toggle('attic-room', attic);
    const spawn = attic ? buildAttic() : p ? (tech ? buildTech(p) : buildRoom(p)) : buildHub();
    L.width = Math.max(L.width, 2400);
    root.style.width = L.width + 'px';
    if (!L.attic && !attic) addLadder(L.width - 150);   // every room has one too, at its far end

    const g = mk('div', 'ground', root);
    g.style.left = '0'; g.style.width = L.width + 'px';
    if (L.notes) {   // the hub: a few notes once, from the left (some are links)
      for (const nt of L.notes) {
        const link = nt.href || nt.copy;
        const s = mk(link ? 'a' : 'span', link ? 'note-link' : '', g);
        s.style.left = nt.x + 'px'; s.textContent = nt.text;
        if (nt.href) {
          s.href = nt.href;
          if (nt.download) s.download = nt.download;     // Resume: download the PDF
          else { s.target = '_blank'; s.rel = 'noopener'; }
        }
        if (nt.copy) copyNote(s, nt.copy);               // email: click to copy the address
        if (nt.id) s.dataset.note = nt.id;
      }
    } else {
      for (let x = 0; x < L.width - 600; x += 1400) {
        const s = mk('span', '', g); s.style.left = (x + 40) + 'px'; s.textContent = L.label;
      }
    }

    // The world loops: draw a copy of the level on each side so you never see an edge.
    for (const side of [-1, 1]) {
      const copy = root.cloneNode(true);
      copy.style.left = side * L.width + 'px';
      copy.setAttribute('aria-hidden', 'true');
      world.appendChild(copy);
    }

    startDeals();
    spawnWalkers(p && p.walkers);
    spawnMonkey(p && p.mascot, spawn + 560);
    me.el = mk('div', '', world); me.el.id = 'player';
    me.el.innerHTML = '<div class="tail"></div><div class="foot a"></div><div class="foot b"></div>'
      + '<div class="bod"></div><div class="scarf"></div><div class="eye a"></div><div class="eye b"></div><div class="cap">' + capSVG() + '</div>';
    me.feet = me.el.querySelectorAll('.foot'); me.tail = me.el.querySelector('.tail'); me.runPh = 0;
    me.el.classList.toggle('capped', tech);
    Object.assign(me, { x: spawn, y: GROUND - me.h, vx: 0, vy: 0, ground: true, on: null, face: 1, sx: 1, sy: 1, wall: 0, cling: 0, lock: 0, wj: false, plunge: null, plungeRefilled: false, pa: 0, roll: null, flop: null, tumble: null, shakes: [], shakeLast: 0 });
    if (swapIn) {   // swapped in place (cap on / off): he stays put and the new room drops in around him
      Object.assign(me, { x: clamp(swapIn.x, 0, L.width - me.w), y: Math.min(swapIn.y, GROUND - me.h), face: swapIn.face, ground: false });
      swapIn = null;
      L.capReady = performance.now() + 1500;
      dropIn();
    }

    // aim wedge shown while clinging: 0° (flat) to 60° (steep), narrow end at the ninja
    const R = 92, t = P.aimMax * Math.PI / 180;
    aimEl = mk('div', '', world); aimEl.id = 'aim';
    aimEl.innerHTML = `<svg width="1" height="1" overflow="visible">
      <path class="wedge" d="M0 0 L${R} 0 A${R} ${R} 0 0 0 ${(R * Math.cos(t)).toFixed(1)} ${(-R * Math.sin(t)).toFixed(1)} Z"/>
      <g class="needle"><line x1="0" y1="0" x2="${R + 8}" y2="0"/><circle cx="${R + 8}" cy="0" r="4"/></g></svg>`;
    aimLine = aimEl.querySelector('.needle');

    // the top-left: a "Max Chow" button that opens the map (a little tree of places to teleport to),
    // and in a project room, the room's name (click it to teleport onto its title)
    buildTree(p, tech);
    techBtn.hidden = !tech;
    if (!techDoc.hidden && !tech) openTechDoc(false);
    document.title = p ? `${p.title} · ${S.name}` : inAttic() ? `settings · ${S.name}` : `${S.name} · projects`;

    collect();
    linkBobs();
    resize();
    if (p) lastSlug = p.slug;
    busy = false;
    // back from a live game (Back, or the eject button): come out of that project's painting
    let back = null;
    try { back = sessionStorage.getItem('emerge'); sessionStorage.removeItem('emerge'); } catch (e) {}
    const h = back && holes.find(h => h.slug === back);
    if (h) startEmerge(h);
    // arriving from the warp's fall: pop out of a portal on this project's page
    let portal = null;
    try { portal = JSON.parse(sessionStorage.getItem('portal') || 'null'); } catch (e) {}
    if (portal && p && portal.slug === p.slug) {   // only the page the shard sent you to uses it up
      try { sessionStorage.removeItem('portal'); } catch (e) {}
      startPortal(portal.tier, spawn);
    }
    cam = camTarget();
    requestAnimationFrame(() => fade.classList.add('off'));
    if (pendingJump) { const j = pendingJump; pendingJump = null; jumpTo(j); }   // "Max Chow" clicked in a room
    if (exitTo) { const s = exitTo; exitTo = null; if (!p) outOfDoor(s); }      // left a room by its door
    arriveFromAttic();                                                          // came back down the hatch
  }

  // Leaving a project room by its "← all projects" door: you step out of that project's "info" door
  // up on its island in the hub (instead of landing on the floor under its painting).
  let exitTo = null;
  function outOfDoor(slug) {
    const d = L.doors.find(d => d.slug === slug);
    if (!d) return;
    // Snap the islands to where their bob has them right now first: a freshly built island sits at its
    // rest height and would jump up to 7px on the next frame, straight past your feet, and you'd drop
    // through. Then stand on the island itself, so you ride its bob from the first frame.
    bobStep(0);
    const b = L.bobs.find(b => b.doorObj === d);
    const plat = b && b.plat;
    Object.assign(me, { x: d.x + d.w / 2 - me.w / 2, y: (plat ? plat.y : d.floor) - me.h, vx: 0, vy: 0,
                        ground: !!plat, on: plat || null, face: 1 });
    dust(me.x + me.w / 2, d.floor, 7);
    cam = camTarget();
  }

  // Teleport: the character vanishes in a puff and pops in standing on the target word, and the camera
  // snaps over. "Max Chow" from a project room goes back to the hub first, then lands you on "Max".
  // Teleporting ends any race you're in (no shortcuts).
  let pendingJump = null;
  function jumpTo(which) {
    if (busy || paused || dive || emerge || warpIn || fallG) return;
    // the hub's places, asked for from a project room: back to the hub first, then teleport
    if (['name', 'projects', 'soon'].includes(which) && currentProject()) { pendingJump = which; location.hash = '#/'; return; }
    if (which === 'projects') which = 'here';   // in the hub, "here" is the "projects →" sign
    let tx, ty, plat = null;
    if (which === 'soon') {   // "more soon": on the floor right under the sign (walking under it is safe)
      const w = L.warp; if (!w) return;
      tx = w.x + w.w / 2 - me.w / 2; ty = GROUND - me.h;
    } else {
      const el = L.jumpTo && L.jumpTo[which];
      plat = el && platforms.find(q => q.el === el);
      if (!plat) return;
      tx = plat.x + plat.w / 2 - me.w / 2; ty = plat.y - me.h;
    }
    if (racing()) endRace();
    dust(me.x + me.w / 2, me.y + me.h, 9);   // gone from here...
    Object.assign(me, { x: tx, y: ty, vx: 0, vy: 0, ground: true, on: plat,
                        swing: null, cling: 0, wall: 0, lock: 0, wj: false, sprint: 0, drop: 0, coyote: P.coyote, airJumps: P.airJumps, plunge: null, plungeRefilled: false, pa: 0, roll: null, flop: null, tumble: null });
    me.sx = 0.4; me.sy = 1.6;
    dust(me.x + me.w / 2, me.y + me.h, 9);   // ...and here
    SND.fx('tp');
    me.el.classList.remove('teleport'); void me.el.offsetWidth; me.el.classList.add('teleport');
    clearTimeout(me.tpTimer); me.tpTimer = setTimeout(() => me.el.classList.remove('teleport'), 500);
    cam = camTarget();
  }

  // ---------- the map: "Max Chow" in the top-left opens a tree of places ----------
  //   Max Chow ─┬─ projects
  //             ├─ settings     (the attic)
  //             └─ more soon    (purple: the warp)
  // Click "Max Chow" to open it, click a place to teleport there. Smash "Max Chow" (keep clicking)
  // and the highlight steps projects → settings → projects…; stop and, a moment later, you go to the
  // highlighted one. Nothing teleports until the tree has finished unfolding.
  const TREE = { open: false, readyAt: 0, hi: -1, timer: null, root: null, el: null, nodes: {} };
  const TREE_ITEMS = [['projects', 'projects'], ['settings', 'settings'], ['soon', 'more soon']];
  const TREE_CYCLE = ['projects', 'settings'];
  const TREE_UNFOLD = 420;   // ms for the tree to finish opening
  function buildTree(p, tech) {
    hudTitle.innerHTML = '';
    clearTimeout(TREE.timer);
    Object.assign(TREE, { open: false, hi: -1, nodes: {} });
    const wrap = mk('div', 'hud-map', hudTitle);
    const root = mk('button', 'hud-root', wrap); root.type = 'button'; root.textContent = S.name;
    root.setAttribute('aria-expanded', 'false'); root.title = 'the map: places to go';
    const tree = mk('div', 'hud-tree', wrap); tree.setAttribute('role', 'menu');
    TREE_ITEMS.forEach(([key, label], i) => {
      const b = mk('button', 'hud-node ' + key, tree); b.type = 'button'; b.textContent = label;
      b.style.setProperty('--i', i); b.setAttribute('role', 'menuitem'); b.tabIndex = -1;
      b.addEventListener('click', e => { e.stopPropagation(); e.currentTarget.blur(); if (performance.now() >= TREE.readyAt) treeGo(key); });
      TREE.nodes[key] = b;
    });
    root.addEventListener('click', e => {
      e.stopPropagation(); e.currentTarget.blur();
      if (!TREE.open) { treeOpen(true); return; }
      // smashing it: step the highlight, and go there once you stop
      TREE.hi = (TREE.hi + 1) % TREE_CYCLE.length;
      treeMark();
      SND.fx('tick');
      clearTimeout(TREE.timer);
      TREE.timer = setTimeout(() => treeGo(TREE_CYCLE[TREE.hi]), 850);
    });
    Object.assign(TREE, { root, el: tree });
    if (!p && inAttic()) {   // in the attic: "settings", in its baby blue
      wrap.append(' / ');
      const here = mk('button', 'hud-jump here attic', wrap); here.type = 'button'; here.textContent = 'settings';
      here.title = 'teleport to the attic name';
      here.addEventListener('click', e => { e.currentTarget.blur(); treeOpen(false); jumpTo('here'); });
    }
    if (p) {   // in a room: its name after a slash, which teleports you onto the room's title
      wrap.append(' / ');
      const here = mk('button', 'hud-jump here', wrap); here.type = 'button';
      here.textContent = p.title.toLowerCase() + (tech ? ' / tech' : '');
      here.title = 'teleport to ' + p.title;
      here.addEventListener('click', e => { e.currentTarget.blur(); treeOpen(false); jumpTo('here'); });
    }
  }
  function treeMark() {
    for (const [k, b] of Object.entries(TREE.nodes)) b.classList.toggle('hi', TREE.hi >= 0 && TREE_CYCLE[TREE.hi] === k);
  }
  function treeOpen(on) {
    if (!TREE.root || on === TREE.open) return;
    TREE.open = on; clearTimeout(TREE.timer);
    TREE.hi = -1; treeMark();
    TREE.root.setAttribute('aria-expanded', String(on));
    TREE.root.parentNode.classList.toggle('open', on);
    for (const b of Object.values(TREE.nodes)) b.tabIndex = on ? 0 : -1;
    if (on) { TREE.readyAt = performance.now() + TREE_UNFOLD; SND.fx('click'); }
  }
  // go to a place (waiting for the tree to finish unfolding first, if it hasn't yet)
  function treeGo(key) {
    const wait = TREE.readyAt - performance.now();
    if (wait > 0) { clearTimeout(TREE.timer); TREE.timer = setTimeout(() => treeGo(key), wait + 10); return; }
    treeOpen(false);
    if (key === 'settings') openAtticFromMap();
    else jumpTo(key);
  }
  // a click anywhere else folds it back up
  addEventListener('pointerdown', e => { if (TREE.open && !e.target.closest('.hud-map')) treeOpen(false); }, true);

  // ---------- the attic: settings, up a ladder ----------
  // A ladder hangs from a hatch in the ceiling: in the hub past "more soon" (just before the world
  // loops back to the name), and at the far end of every room. Jump up and touch it and you grab on;
  // the ladder is hauled up through the hatch with you on it, into the attic, where the settings are
  // big buttons on the wall next to you. "climb down" (or Esc) lowers you back down.
  const LADDER = { w: 46, bottom: 664, up: 1.0, down: 0.7 };   // bottom: you have to jump to reach it
  let climb = null;
  function addLadder(x) {
    const hatch = mk('div', 'hatch', root); hatch.style.left = (x - 14) + 'px';
    const el = mk('div', 'ladder', root); el.style.left = x + 'px'; el.style.height = LADDER.bottom + 'px';
    const rails = mk('div', 'rails', el);
    const tag = mk('span', 'ladder-tag', root); tag.textContent = 'settings ↑';   // beside its bottom rung
    tag.style.left = (x + LADDER.w + 8) + 'px'; tag.style.top = (LADDER.bottom - 18) + 'px';
    el.setAttribute('aria-hidden', 'true'); hatch.setAttribute('aria-hidden', 'true');
    L.attic = { x, el, rails, tag };
  }
  function ladderTouched() {
    const a = L.attic;
    const on = a && !climb && me.x + me.w > a.x + 6 && me.x < a.x + LADDER.w - 6 && me.y < LADDER.bottom - 6 && me.y + me.h > 0;
    // just climbed down: it only grabs you again once you've let go of it and come back
    if (a && a.away) { if (!on) a.away = false; return false; }
    return on;
  }
  // grab on: the ladder (and you) go up through the hatch
  function startClimb(fromMap) {
    const a = L.attic; if (!a) return;
    if (racing()) endRace();
    busy = true;
    climb = { dir: 1, t: fromMap ? LADDER.up : 0, y0: fromMap ? LADDER.bottom - me.h - 30 : Math.min(me.y, LADDER.bottom - me.h - 8) };
    Object.assign(me, { x: a.x + LADDER.w / 2 - me.w / 2, vx: 0, vy: 0, ground: false, on: null, swing: null, cling: 0, wall: 0, roll: null, flop: null, tumble: null, plunge: null });
    me.sx = 0.8; me.sy = 1.2;
    if (!fromMap) SND.fx('creak');
    updateClimb(0);
  }
  function updateClimb(dt) {
    const a = L.attic, c = climb, dur = c.dir > 0 ? LADDER.up : LADDER.down;
    c.t = Math.min(dur, c.t + dt);
    const q = c.t / dur, e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
    const k = c.dir > 0 ? e : 1 - e;                       // 0: hanging down, 1: hauled up into the attic
    const lift = k * (LADDER.bottom + 60);
    a.rails.style.transform = `translateY(${-lift}px)`;
    a.tag.style.opacity = String(1 - k);
    me.x = a.x + LADDER.w / 2 - me.w / 2;
    me.y = c.y0 - lift;
    me.el.style.opacity = me.y + me.h < 6 ? '0' : '1';   // through the hatch, out of sight
    if (c.t < dur) return;
    if (c.dir > 0) { climb = { ...c, done: true }; goAttic(); }
    else {   // back down: let go at the bottom and drop to the floor
      climb = null; busy = false; me.el.style.opacity = '1'; a.away = true;
      me.vy = 0; me.ground = false; me.y = c.y0;
    }
  }
  // Up the ladder: remember where you came from, and go to the attic (#/attic)
  function goAttic() {
    try { sessionStorage.setItem('atticFrom', location.hash && location.hash !== '#/attic' ? location.hash : '#/'); } catch (e) {}
    fade.classList.remove('off');
    setTimeout(() => { location.hash = '#/attic'; }, 300);
  }
  // from the map: straight up into the attic (the same as climbing, without the climb)
  function openAtticFromMap() {
    if (inAttic() || busy || paused || dive || emerge || warpIn || fallG) return;
    busy = true; SND.fx('tp'); goAttic();
  }
  // down the hatch: back to where you came up, hanging off the bottom of that ladder as it lowers
  function leaveAttic() {
    let back = '#/';
    try { back = sessionStorage.getItem('atticFrom') || '#/'; sessionStorage.setItem('atticBack', '1'); } catch (e) {}
    location.hash = back;
  }
  function arriveFromAttic() {
    let flag = null;
    try { flag = sessionStorage.getItem('atticBack'); sessionStorage.removeItem('atticBack'); } catch (e) {}
    if (!flag || !L.attic) return;
    const a = L.attic;
    me.x = a.x + LADDER.w / 2 - me.w / 2; me.face = 1;
    busy = true; SND.fx('creak');
    climb = { dir: -1, t: 0, y0: LADDER.bottom - me.h - 30 };
    updateClimb(0);
    cam = camTarget();
  }
  const inAttic = () => location.hash === '#/attic';

  // ---------- the attic itself: a little room you can run and jump around in ----------
  // Rafters overhead, round windows in the gables, crates to jump off. The settings are things you
  // play with: music and sound effects are sliders, a block on a rail along the floor that you push
  // (run into it from the left to push it right, from the right to push it back); where it stops,
  // out of 8, is the volume. Screen shake is a big button in the floor: jump on it to flip it.
  // The hatch you came up through takes you back down (↓, ↑, or click it).
  const ATTIC = { width: 2700, knob: 46, steps: 8 };
  function buildAttic() {
    const W = ATTIC.width;
    L.width = W;
    deco('attic-wall', 0, -600, '', false).style.width = W + 'px';
    for (let gx = 0; gx < W; gx += 900) {   // the roof: an A-frame every 900px, a round window in each gable
      const g = deco('attic-gable', gx, -600, '', false);
      g.style.width = '900px';
      deco('attic-window', gx + 390, 40, '<i></i>', false);
    }
    deco('attic-bulb', 1240, -600, '<i></i>', false);
    deco('attic-bulb', 2120, -600, '<i></i>', false);
    // the hatch in the floor, the ladder poking up out of it: the way back down
    const hx = 150;
    const hatch = deco('attic-exit', hx, GROUND - 10, '<div class="hole"></div><div class="rungs"></div><div class="prompt">↓ climb down</div>', false);
    hatch.dataset.door = L.doors.length;
    L.doors.push({ x: hx, w: 120, floor: GROUND, el: hatch, go: leaveAttic, down: true });
    // the room's name up on the wall (the words are platforms, like everywhere else)
    const title = text({ x: 360, y: 250, size: 88, cls: 'display attic-title', text: 'the attic' });
    L.jumpTo = { here: title.querySelector('.word') };
    text({ x: 366, y: 372, size: 15, cls: 'mono ghost', solid: false, text: 'settings · push the sliders · jump on the button' });
    // crates (solid: stand on them, cling to their sides) and a couple of shelves
    const crate = (x, w, h, y) => {
      const c = mk('div', 'ledge solid crate', root);
      Object.assign(c.style, { left: x + 'px', top: (y ?? GROUND - h) + 'px', width: w + 'px', height: h + 'px' });
      return c;
    };
    crate(470, 72, 72); crate(542, 72, 72); crate(506, 64, 64, GROUND - 136);
    crate(1530, 80, 80); crate(1556, 56, 56, GROUND - 136);
    crate(2420, 90, 90); crate(2510, 70, 70); crate(2445, 60, 60, GROUND - 150);
    const shelf = (x, w, y) => { const e = mk('div', 'ledge attic-shelf', root); Object.assign(e.style, { left: x + 'px', top: y + 'px', width: w + 'px' }); };
    shelf(760, 170, 560); shelf(1250, 150, 470); shelf(1960, 170, 560);
    // the sliders and the button
    L.sliders = [slider('music', 'music', 900, 1420), slider('sfx', 'sound effects', 1680, 2200)];
    L.shakeBtn = floorButton(2270);
    L.label = 'the attic  ·  settings  ·  ↓ on the hatch to climb back down';
    return hx + 150;
  }
  // a volume slider: a rail from x0 to x1 (the knob's left edge), a knob block on it, and a board
  // above showing the 8 steps filled up to where the knob sits
  function slider(key, label, x0, x1) {
    const K = ATTIC.knob, step = (x1 - x0) / ATTIC.steps;
    const rail = deco('attic-rail', x0, GROUND - 8, '', false); rail.style.width = (x1 - x0 + K) + 'px';
    const board = deco('attic-board', x0, GROUND - 210, `<div class="nm">${label}</div><div class="bar">${'<i></i>'.repeat(ATTIC.steps)}</div><div class="val"></div>`, false);
    board.style.width = (x1 - x0 + K) + 'px';
    const knob = deco('attic-knob', x0, GROUND - K, '<i></i>', false);
    const sl = { key, x0, x1, step, x: x0 + SET[key] * step, knob, board, segs: [...board.querySelectorAll('.bar i')], val: board.querySelector('.val'), touched: false, last: SET[key] };
    paintSlider(sl);
    return sl;
  }
  function paintSlider(sl) {
    sl.knob.style.left = sl.x + 'px';
    const v = SET[sl.key];
    sl.segs.forEach((seg, i) => seg.classList.toggle('on', i < v));
    sl.val.textContent = v ? v + ' / 8' : 'off';
  }
  // the shake button: a big round button set into the floor; landing on it flips the setting
  function floorButton(x) {
    const el = deco('attic-button', x, GROUND - 22, '<div class="cap"></div><div class="lamp"></div><div class="nm">screen shake</div><div class="st"></div>', false);
    el.style.pointerEvents = 'auto';
    const b = { x, w: 110, el, on: false };
    el.addEventListener('click', () => flipShake(b));
    paintShake(b);
    return b;
  }
  function paintShake(b) {
    b.el.classList.toggle('lit', !!SET.shake);
    b.el.querySelector('.st').textContent = SET.shake ? 'on · in the tunnel' : 'off';
  }
  function flipShake(b) {
    SET.shake = !SET.shake; saveSet(); paintShake(b); syncListSettings();
    SND.fx('toggle', SET.shake);
    b.el.classList.remove('press'); void b.el.offsetWidth; b.el.classList.add('press');
  }
  // every frame in the attic: pushing the slider knobs, and standing on the button
  function atticStep(dt) {
    const K = ATTIC.knob;
    for (const sl of L.sliders) {
      const overlapY = me.y + me.h > GROUND - K + 6;
      const overlapX = me.x + me.w > sl.x && me.x < sl.x + K;
      let pushing = false;
      if (overlapY && overlapX && !busy) {
        pushing = true;
        if (me.x + me.w / 2 < sl.x + K / 2) {          // you're on its left: it goes right
          sl.x = me.x + me.w;
          if (sl.x > sl.x1) { sl.x = sl.x1; me.x = sl.x - me.w; me.vx = Math.min(me.vx, 0); }
        } else {                                       // on its right: it goes left
          sl.x = me.x - K;
          if (sl.x < sl.x0) { sl.x = sl.x0; me.x = sl.x + K; me.vx = Math.max(me.vx, 0); }
        }
        me.vx *= Math.pow(0.04, dt);                   // it's heavy: pushing slows you down
      }
      // let go and it settles onto the nearest step
      if (!pushing) { const tgt = sl.x0 + Math.round((sl.x - sl.x0) / sl.step) * sl.step; sl.x += (tgt - sl.x) * Math.min(1, dt * 14); }
      const v = clampN((sl.x - sl.x0) / sl.step);
      if (v !== SET[sl.key]) { SET[sl.key] = v; if (SET.muted) setMuted(false); saveSet(); SND.levels(); SND.fx('tick'); syncListSettings(); }
      sl.knob.classList.toggle('pushed', pushing);
      paintSlider(sl);
    }
    const b = L.shakeBtn;
    if (b) {
      const onIt = me.ground && !me.on && me.x + me.w > b.x + 14 && me.x < b.x + b.w - 14;
      if (onIt && !b.on) flipShake(b);
      b.on = onIt;
      b.el.classList.toggle('down', onIt);
    }
  }
  // Work out where every word/image sits in world coordinates.
  function worldPos(e) { let x = 0, y = 0; while (e && e !== world) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return { x, y }; }
  function collect() {
    // paintings are not platforms: they're holes you dive into
    platforms = [...root.querySelectorAll('.word, .ledge, .pic:not(.painting)')].map(e => {
      const { x, y } = worldPos(e), isWord = e.classList.contains('word'), h = e.offsetHeight;
      return { el: e, x: x + (isWord ? 2 : 0), w: e.offsetWidth - (isWord ? 4 : 0), y: y + (isWord ? Math.round(h * 0.22) : 0),
               h, solid: e.classList.contains('solid') };
    });
    // words side by side on one line are one walkway: stretch each word over the space to the next,
    // so walking along a line (like "Max Chow") never drops you through the gap between two words
    for (let i = 0; i + 1 < platforms.length; i++) {
      const a = platforms[i], b = platforms[i + 1];
      if (!a.el.classList.contains('word') || !b.el.classList.contains('word') || a.el.parentNode !== b.el.parentNode) continue;
      const gap = b.x - (a.x + a.w);
      if (a.y === b.y && gap > 0 && gap < a.h * 0.6) a.w += gap;
    }
    solids = platforms.filter(p => p.solid);
    if (L.cap) Object.assign(L.cap, { x: L.cap.el.offsetLeft, y: L.cap.el.offsetTop, w: L.cap.el.offsetWidth, h: L.cap.el.offsetHeight });
    holes = [...L.art].map(([el, info]) => ({ el, ...worldPos(el), w: el.offsetWidth, h: el.offsetHeight, slug: info.slug, go: info.go,
                                              floor: info.floor ?? GROUND }));   // floor: what you land on below it
    if (L.warp) { const { x, y } = worldPos(L.warp.el); Object.assign(L.warp, { x, y, w: L.warp.el.offsetWidth, h: L.warp.el.offsetHeight }); }
  }

  // ---------- diving into a painting ----------
  // The camera zooms in on the painting, the ninja hops up over the frame's lip and drops
  // down into the canvas, the canvas ripples and the screen blurs, then the project's game opens.
  const DIVE = { hop: 0.38, sink: 0.5, ripple: 0.5, blur: 0.72, end: 1.0, zoom: 2.3 };
  const ease = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  function startDive(h) {
    if (busy) return;
    busy = true;
    SND.fx('dive');
    lastSlug = h.slug;
    // so Back from a live game returns you here, coming back out of this painting
    try { sessionStorage.setItem('lastSlug', h.slug); sessionStorage.setItem('emerge', h.slug); } catch (e) {}
    dive = { h, t: 0, x0: me.x, y0: me.y, rippled: false, blurred: false };
    me.vx = me.vy = 0; me.cling = 0; me.wall = 0;
  }
  function updateDive(dt) {
    const d = dive, h = d.h;
    d.t += dt;
    const cx = h.x + h.w / 2 - me.w / 2, lip = h.y - me.h - 46, mid = h.y + h.h * 0.5 - me.h / 2;
    let x, y, s = 1;
    if (d.t < DIVE.hop) {                       // arc up and over the top edge of the frame
      const p = ease(d.t / DIVE.hop);
      x = d.x0 + (cx - d.x0) * p;
      y = d.y0 + (lip - d.y0) * p - Math.sin(Math.PI * p) * 40;
      me.face = Math.sign(cx - d.x0) || me.face;
    } else {                                    // drop down into the canvas, shrinking into the distance
      const q = Math.min(1, (d.t - DIVE.hop) / DIVE.sink);
      x = cx; y = lip + (mid - lip) * q * q; s = 1 - 0.8 * q * q;
    }
    me.x = x; me.y = y;
    me.sx = me.sy = s;
    me.el.style.opacity = d.t < DIVE.hop ? 1 : Math.max(0, 1 - (d.t - DIVE.hop) / DIVE.sink);
    if (!d.rippled && d.t > DIVE.ripple) { d.rippled = true; h.el.classList.add('ripple'); }
    if (!d.blurred && d.t > DIVE.blur) { d.blurred = true; viewport.classList.add('blur'); fade.classList.remove('off'); }
    if (d.t > DIVE.end) { dive = null; leaving = true; h.go(); }   // the live game (or the info room)
  }

  const aimAngle = () => P.aimMax / 2 * (1 - Math.cos(2 * Math.PI * me.aimT / P.sweep));

  function wallJump() {
    secret('wall-jump');
    const a = aimAngle() * Math.PI / 180;
    me.vx = -me.wall * P.wj * Math.cos(a);
    me.vy = -P.wj * Math.sin(a);
    me.face = -me.wall;
    me.cling = 0; me.wall = 0; me.lock = P.wjLock; me.wj = true; me.buffer = 0;
    squishJump(1);
  }
  // While clinging (holding toward the wall), pressing up launches you off along the aim line.
  const clinging = () => me.cling > 0 && me.wall !== 0;

  function go(d) {
    if (busy) return;
    busy = true;
    me.el.classList.add('entering');
    fade.classList.remove('off');
    setTimeout(d.go, 380);
  }

  // ---------- input ----------
  const JUMP = ['Space', 'KeyZ', 'KeyK'], UP = ['ArrowUp', 'KeyW'], ENTER = ['KeyE', 'Enter'], DOWN = ['ArrowDown', 'KeyS'];
  const GAME_KEYS = [...JUMP, ...UP, ...ENTER, ...DOWN, 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'];

  // ↑ / W (and the on-screen ▲): go through a door you're standing at, otherwise jump.
  // Space / Z / K always jump, so hopping off an island next to its door doesn't open the door.
  function pressUp() {
    if (busy) return;
    if (!me.swing && !clinging() && L.near && !racing()) go(L.near);   // mid-race, ↑ by a door just jumps
    else pressJump();
  }
  function pressJump() {
    if (busy) return;
    learnStep(0, 1);
    if (me.flop) { if (me.flop.t < 0.25) return; endFlop(); }   // a moment face-down before you can scramble up
    if (me.swing) letGo(true);
    else if (clinging()) wallJump();
    else if (!me.ground && me.coyote <= 0 && me.airJumps > 0) airJump();   // a fresh press in mid-air (also jumps out of a head dive)
    else me.buffer = P.buffer;
  }
  // Double jump: one more jump in mid-air, a touch weaker than the ground jump, with a puff under the feet.
  function airJump() {
    me.airJumps--;
    me.plunge = null;   // jumping out of a head dive
    me.vy = -P.jump * P.airJump;
    me.wj = false; me.buffer = 0; me.on = null;
    squishJump(0.75);   // a smaller, snappier squish in mid-air
    dust(me.x + me.w / 2, me.y + me.h);
  }
  function pressDown() {
    if (me.swing) { letGo(false); return; }
    if (!busy && L.near && L.near.down) { go(L.near); return; }   // the attic's hatch: down you go
    if (!busy && !me.ground && !me.plunge && !(me.cling > 0 && me.wall !== 0)) { startPlunge(); return; }
    // standing on "Max" or "Chow" in the hub: ↓ starts (or restarts) that word's race instead of dropping through
    if (L.raceStarts && me.ground && me.on) {
      const id = Object.keys(L.raceStarts).find(k => L.raceStarts[k] === me.on.el);
      if (id) { startRace(id); return; }
    }
    // dropping through a word or ledge: a quick squish down, then the body stretches as it falls
    if (me.on && !me.on.solid) { me.drop = 0.22; me.y += 2; me.ground = false; me.sx = 1.32; me.sy = 0.62; me.svx = me.svy = 0; }
  }

  // Head dive: ↓ in mid-air. He hangs for a blink, tips head-first and shoots down and forward,
  // much faster than a fall. The first dive in each trip through the air gives back one jump, so you
  // can jump, dive, and jump out of it again (once: then you're committed until you land). Landing
  // from a dive is a slam: a big squash, a wide puff of dust, and rock chips off an island.
  function startPlunge() {
    // a dive keeps the speed you were already running at (never slower than its own push forward)
    // standing (nearly) still, it goes straight down instead
    me.plunge = { t: 0, y0: me.y, vx: Math.abs(me.vx) < 60 ? 0 : Math.max(P.plungeVx, Math.abs(me.vx)) };
    me.vy = -120; me.vx = me.face * me.plunge.vx; me.sprint = 0; me.drop = 0;
    if (!me.plungeRefilled) { me.plungeRefilled = true; me.airJumps = Math.max(me.airJumps, 1); }
    me.sx = 0.82; me.sy = 1.22; me.svx = me.svy = 0;   // tucks long and thin, like diving into water
  }
  // A roll keeps your momentum: it starts at the speed you hit the ground with (at least rollVx), and a
  // dive from higher up adds more. Faster rolls last longer and go further, and he turns over like a
  // ball, so a long roll is several somersaults (always finishing upright).
  function startRoll(dir, fromAngle, speed, drop) {
    const v = Math.min(1150, Math.max(P.rollVx, speed || 0) + Math.max(0, drop || 0) * 0.55);
    const T = clamp(P.rollTime * (0.7 + 0.3 * v / P.rollVx) + Math.max(0, drop || 0) / 1000 * 0.4, 0.3, 1.15);
    const dist = v * T * 0.85;                                  // how far the roll carries (see the speed curve in step)
    const turns = clamp(Math.round((dist + fromAngle / 360 * 94) / 94), 1, 6);   // ~94px per turn: a ball about 30px across
    me.roll = { t: 0, dir, a0: fromAngle, v, T, dist, end: turns * 360 };
    me.vx = dir * v; me.face = dir;
  }
  // Flop: a face-plant. He lands flat on his front, skids, lies there a moment, then pops back up.
  function startFlop(dir) {
    me.flop = { t: 0, dir };
    me.face = dir; me.vx = dir * 260; me.lock = 0.75;   // no walking while face-down
    squishLand(1);
  }
  function endFlop() {
    me.flop = null; me.lock = 0;
    squishJump(0.45, surface());   // springs back up; the render swings him upright
  }
  function endRoll() {
    me.roll = null;
    me.pa = 0;   // the roll went all the way round: he's upright again
    squishLand(0.35);   // a little bounce as he comes up onto his feet
  }
  function plungeTrail() {
    const d = mk('i', 'dust run', root), sz = 6 + Math.random() * 4;
    d.style.width = d.style.height = sz.toFixed(1) + 'px';
    d.style.left = (me.x + me.w / 2 - me.face * 8 - sz / 2) + 'px';
    d.style.top = (me.y + 4) + 'px';
    d.style.setProperty('--dx', (-me.face * (6 + Math.random() * 8)).toFixed(1) + 'px');
    d.style.setProperty('--dy', (-(10 + Math.random() * 10)).toFixed(1) + 'px');
    setTimeout(() => d.remove(), 560);
  }

  // ---------- the control hints fade once you've got the hang of it ----------
  // Run a bit and jump a few times and the hints in the hub fade away, for good (remembered), so the
  // home screen is just the name for anyone coming back.
  const LEARN = { dist: 900, jumps: 3 };
  const learn = { d: 0, j: 0, done: false };
  try { learn.done = localStorage.getItem('pf-learned') === '1'; } catch (e) {}
  if (learn.done) world.classList.add('learned');
  function learnStep(d, j) {
    if (learn.done) return;
    learn.d += d; learn.j += j;
    if (learn.d >= LEARN.dist && learn.j >= LEARN.jumps) {
      learn.done = true; world.classList.add('learned');
      try { localStorage.setItem('pf-learned', '1'); } catch (e) {}
    }
  }

  // ---------- the secret's clue ----------
  // Every so often a quick orange line runs once round "Max" or "Chow", the words the races start
  // from. Nothing says why. (Not mid-race, not with reduced motion on.)
  const TRACE = { min: 9, max: 18, pad: 6 };
  let traceIn = TRACE.min, traceWhich = 0;
  function traceStep(dt) {
    if (!L.raceStarts || racing() || busy || RM) return;
    traceIn -= dt;
    if (traceIn > 0) return;
    traceIn = TRACE.min + Math.random() * (TRACE.max - TRACE.min);
    const w = traceWhich++ % 2 ? L.raceStarts.chow : L.raceStarts.max;
    // the letters sit in the lower part of the word's box: trace round them, not the line-height
    const top = Math.round(w.offsetHeight * 0.2), W = w.offsetWidth + TRACE.pad * 2, H = Math.round(w.offsetHeight * 0.74) + TRACE.pad;
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), r = document.createElementNS(NS, 'rect');
    svg.setAttribute('class', 'trace'); svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.style.left = -TRACE.pad + 'px'; svg.style.top = (top - TRACE.pad / 2) + 'px';
    Object.entries({ x: 1.5, y: 1.5, width: W - 3, height: H - 3, rx: 10, pathLength: 100 }).forEach(([k, v]) => r.setAttribute(k, v));
    svg.appendChild(r); w.appendChild(svg);
    svg.addEventListener('animationend', () => svg.remove());
    setTimeout(() => svg.remove(), 2000);   // in case the animation never runs
  }

  // ---------- the races ----------
  // Two races start from the name in the hub. Stand on a word (it lights up under your feet) and
  // press ↓; the clock starts the moment you leave the word. ↓ on the word again restarts with the
  // clock back at 0. Mid-race, paintings, doors and the "more soon." warp are off, so a stray jump
  // can't pull you out of the race. The line above each word shows that race's most recent time and
  // your best time ever (kept in this browser; they don't reset).
  //   "Max":  the relay. Ten small pads appear in the sky at uneven distances (the next one is lit):
  //           out right, up, back left high, down, then home onto "Max".
  //   "Chow": the island run. Jump right off "Chow" onto the first floating rock island, then keep
  //           running right across every island (the next one's grass is lit), on past the end of the
  //           hub until the world wraps around, and land on "Max" to stop the clock.
  // Both races show the final time big in red in the middle of the screen.
  // Relay pad: [x offset of its left edge, y offset of its surface] from Max's walkable surface, width.
  const RACES = {
    max: {
      key: 'pf-relay-daily', goal: 'max', bigFinish: true,
      pads: [
        [248, -72, 44], [438, -120, 40], [638, -68, 40], [708, -214, 40],     // out to the right, then up
        [508, -252, 38], [318, -204, 36], [138, -264, 36], [-62, -214, 36],   // back to the left, high
        [208, -124, 36], [48, -114, 36]                                       // a long drop right, then home
      ]
    },
    chow: {
      key: 'pf-race-chow', goal: 'max', islands: true, bigFinish: true,
      // where each island glides to for the race: [further right, up (-) / down (+)] from its usual
      // spot. Gaps grow from 210 to 280 and the heights see-saw, so every hop is a running double
      // jump up or a long drop. (Not much lower than home: the project text sits under the islands.)
      shift: [[0, 0], [70, -140], [140, 20], [210, -130], [280, 10]]
    }
  };
  // send the hub's islands to their race spots (or home), and fade the paintings and doors meanwhile
  function islandRace(shift) {
    L.bobs.forEach((b, i) => { const s = shift ? shift[i % shift.length] : [0, 0]; b.tx = s[0]; b.ty = s[1]; });
    world.classList.toggle('island-race', !!shift);
  }
  let race = null;   // { id, checks, made, next, start, startEl, goal, goalEl, t, started, finished }
  const racing = () => !!(race && !race.finished);
  const fmtTime = (t) => t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}` : t.toFixed(2) + 's';
  const today = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD in local time
  // Saved per race as { day, t: your best ever, recent: the last finished run }. No daily reset: older
  // saves (from when it did reset each day) carry their best over. `day` only records the last run.
  function raceToday(id) {
    try {
      const d = JSON.parse(localStorage.getItem(RACES[id].key));
      if (!d || typeof d.t !== 'number') return { best: null, recent: null };
      return { best: d.t, recent: typeof d.recent === 'number' ? d.recent : d.t };
    } catch (e) { return { best: null, recent: null }; }
  }
  function relayHintText(id) {   // the line above a word, once there's a finished run
    const { best, recent } = raceToday(id);
    return best != null ? `recent: ${fmtTime(recent)}  ·  your best: ${fmtTime(best)}` : '';
  }
  const finalEl = document.getElementById('race-final');
  // the clock while you race: top middle, counting up; the last 10 seconds before the limit turn it red
  const clockEl = document.getElementById('race-clock');
  function showClock(r) {
    clockEl.hidden = !r;
    if (!r) return;
    clockEl.textContent = fmtTime(Math.min(r.t, RACE_LIMIT));
    clockEl.classList.toggle('late', r.t >= RACE_LIMIT - 10);
  }
  let finalTimer = 0;
  function startRace(id) {
    endRace();
    const R = RACES[id];
    const startEl = L.raceStarts[id], goalEl = L.raceStarts[R.goal];
    const start = platforms.find(p => p.el === startEl), goal = platforms.find(p => p.el === goalEl);
    if (!start || !goal) return;
    let checks, made = false;
    if (R.islands) {
      checks = L.bobs.map(b => b.plat).filter(Boolean);   // the hub's islands, left to right
    } else {
      made = true;
      checks = R.pads.map(([dx, dy, w], i) => {
        const el = mk('div', 'relay-pad', root);
        Object.assign(el.style, { left: (start.x + dx) + 'px', top: (start.y + dy) + 'px', width: w + 'px', animationDelay: (i * 40) + 'ms' });
        const plat = { el, x: start.x + dx, y: start.y + dy, w, h: 12, solid: false };
        platforms.push(plat);
        return plat;
      });
    }
    if (!checks.length) return;
    checks[0].el.classList.add('next');
    race = { id, checks, made, next: 0, start, startEl, goal, goalEl, t: 0, started: false, finished: false, arrows: [] };
    // the island run: a faint ››› in each gap (Chow → first island, island → island, and on past the
    // last one), pointing the way; each fades once you've made the hop it points across
    if (R.islands) race.arrows = checks.concat(null).map(() => { const a = mk('div', 'race-arrow', root); a.innerHTML = '<i></i><i></i><i></i>'; return a; });
    placeArrows(race);
    startEl.classList.add('relay-start');
    world.classList.add('racing');
    if (R.shift) islandRace(R.shift);
    hideFinal();
    showClock(race);
  }
  // keep each gap's arrow midway between the two platforms either side of it (the islands glide and bob)
  function placeArrows(r) {
    r.arrows.forEach((el, k) => {
      const a = k ? r.checks[k - 1] : r.start, b = r.checks[k];
      const x = b ? (a.x + a.w + b.x) / 2 : a.x + a.w + 110, y = (b ? Math.min(a.y, b.y) : a.y) - 44;
      el.style.left = (x - 25) + 'px'; el.style.top = y + 'px';
      el.classList.toggle('past', r.next > k);
    });
  }
  function clearChecks(r) {
    world.classList.remove('racing');
    (r.arrows || []).forEach(el => el.remove()); r.arrows = [];
    if (r.made) {
      platforms = platforms.filter(p => !r.checks.includes(p));
      r.checks.forEach(p => p.el.remove());
    } else r.checks.forEach(p => p.el.classList.remove('next', 'done'));
    r.checks = [];
  }
  function endRace() {
    if (race) {
      clearChecks(race);
      race.startEl.classList.remove('relay-start');
      race.goalEl.classList.remove('relay-goal');
      if (RACES[race.id].shift && L && L.bobs) islandRace(null);
    }
    race = null;
    showClock(null);
  }
  function raceStep(dt) {
    const r = race;
    if (r.finished) return;
    if (r.arrows.length) placeArrows(r);
    if (!r.started) {
      if (me.on === r.start) return;          // the clock waits until you leave the word
      r.started = true;
    }
    r.t += dt;
    if (r.t >= RACE_LIMIT) { timeUp(); return; }
    showClock(r);   // too slow: the race is called off, nothing saved
    if (r.next < r.checks.length) {
      if (me.on === r.checks[r.next]) {
        r.checks[r.next].el.classList.replace('next', 'done');
        r.next++;
        if (r.next < r.checks.length) r.checks[r.next].el.classList.add('next');
        else { r.startEl.classList.remove('relay-start'); r.goalEl.classList.add('relay-goal'); }   // all done: head for the goal
      }
    } else if (me.on === r.goal) finishRace();
  }
  // Both races have a 1 minute limit. Run out of time and the race ends where you are: "time's up"
  // in big red, the relay pads fade (or the islands glide home), and no time is recorded.
  const RACE_LIMIT = 60;
  function timeUp() {
    const r = race;
    r.finished = true;
    showClock(null);
    r.startEl.classList.remove('relay-start');
    r.goalEl.classList.remove('relay-goal');
    if (RACES[r.id].bigFinish) showFinal(null);
    if (RACES[r.id].shift) islandRace(null);
    if (r.made) {
      const mine = r.checks;
      mine.forEach((p, i) => setTimeout(() => p.el.classList.add('gone'), 300 + i * 40));
      setTimeout(() => { if (race === r) clearChecks(r); }, 1200);
    } else clearChecks(r);
  }
  function finishRace() {
    const r = race;
    r.finished = true;
    showClock(null);
    r.goalEl.classList.remove('relay-goal');
    const t = Math.round(r.t * 100) / 100, best = raceToday(r.id).best;
    try { localStorage.setItem(RACES[r.id].key, JSON.stringify({ day: today(), t: best == null ? t : Math.min(best, t), recent: t })); } catch (e) {}
    L.raceHints[r.id].textContent = relayHintText(r.id);
    if (RACES[r.id].bigFinish) showFinal(t);
    secret(r.id === 'max' ? 'relay' : 'island-run');
    if (RACES[r.id].shift) islandRace(null);   // the islands glide home
    // relay pads fade away; island highlights clear
    if (r.made) {
      const mine = r.checks;
      mine.forEach((p, i) => setTimeout(() => p.el.classList.add('gone'), 300 + i * 40));
      setTimeout(() => { if (race === r) clearChecks(r); }, 1200);
    } else clearChecks(r);
  }
  // the island run's final time: big, red, in the middle of the screen, then it fades
  function showFinal(t) {
    clearTimeout(finalTimer);
    finalEl.textContent = t == null ? "time's up" : fmtTime(t);
    finalEl.classList.toggle('timeup', t == null);
    finalEl.hidden = false;
    finalEl.classList.remove('on'); void finalEl.offsetWidth; finalEl.classList.add('on');
    finalTimer = setTimeout(hideFinal, 4000);
  }
  function hideFinal() {
    clearTimeout(finalTimer);
    finalEl.classList.remove('on');
    finalTimer = setTimeout(() => { finalEl.hidden = true; }, 400);
  }

  // ---------- bobbing islands ----------
  // Hub islands float gently up and down, each on its own rhythm, carrying their door (and the
  // ninja, if he's standing on one). The paintings never move. The collision boxes move with them.
  // During the island race each island also glides to a race spot (higher or lower, further apart)
  // and glides home again when the race ends.
  let bobT = 0;
  function linkBobs() {
    for (const b of L.bobs) {
      b.plat = platforms.find(p => p.el === b.isl);
      b.doorObj = L.doors.find(d => d.el === b.door);
      b.doorFloor = b.doorObj.floor;
    }
  }
  function bobStep(dt) {
    bobT += dt;
    const glide = 1 - Math.exp(-dt * 3.2);
    for (const b of L.bobs) {
      b.rx += (b.tx - b.rx) * glide; b.ry += (b.ty - b.ry) * glide;
      const dy = (RM ? 0 : b.amp * Math.sin(2 * Math.PI * bobT / b.period + b.phase)) + b.ry, delta = dy - b.dy;
      const dx = b.rx, deltaX = dx - b.dx;
      if (Math.abs(delta) < 0.01 && Math.abs(deltaX) < 0.01) continue;
      b.dy = dy; b.dx = dx;
      if (b.plat) { b.plat.y += delta; b.plat.x += deltaX; }
      if (b.doorObj) { b.doorObj.floor += delta; b.doorObj.x += deltaX; }
      if (me.on && me.on === b.plat) { me.y += delta; me.x += deltaX; }   // ride along
      b.isl.style.marginTop = dy + 'px'; b.isl.style.marginLeft = dx + 'px';
      b.door.style.marginBottom = (-dy) + 'px'; b.door.style.marginLeft = dx + 'px';
    }
  }

  // ---------- coming back out of a painting ----------
  // The reverse of a dive: the camera starts zoomed in on the painting, the canvas ripples, the ninja
  // grows out of it toward you and drops down to land just below the painting.
  const EMERGE = { grow: 0.4, drop: 0.45, zoom: 2.3, zoomOut: 1.0 };
  function startEmerge(h) {
    busy = true;
    emerge = { h, t: 0, landed: false };
    me.x = h.x + h.w / 2 - me.w / 2; me.y = h.y + h.h / 2 - me.h / 2;
    me.vx = me.vy = 0; me.sx = me.sy = 0.2; me.el.style.opacity = 0;
    h.el.classList.add('unripple');
    setTimeout(() => h.el.classList.remove('unripple'), 700);
  }
  function updateEmerge(dt) {
    const e = emerge, h = e.h;
    e.t += dt;
    const cx = h.x + h.w / 2 - me.w / 2, mid = h.y + h.h / 2 - me.h / 2, land = h.floor - me.h;
    if (e.t < EMERGE.grow) {                    // grow out of the canvas toward you
      const q = ease(e.t / EMERGE.grow);
      me.x = cx; me.y = mid;
      me.sx = me.sy = 0.2 + 0.8 * q;
      me.el.style.opacity = Math.min(1, q * 1.5);
    } else if (!e.landed) {                     // hop out and drop down below the painting
      const q = Math.min(1, (e.t - EMERGE.grow) / EMERGE.drop);
      me.x = cx; me.y = mid + (land - mid) * q * q - Math.sin(Math.PI * q) * 28;
      me.sx = me.sy = 1; me.el.style.opacity = 1;
      if (q >= 1) {
        e.landed = true;
        me.y = land; me.vy = 0; me.ground = true;
        me.sx = 1.3; me.sy = 0.75;
        dust(me.x + me.w / 2, me.y + me.h);
        busy = false;                           // you can move while the camera finishes pulling back
      }
    }
    if (e.t > EMERGE.grow + EMERGE.drop + EMERGE.zoomOut) emerge = null;
  }

  // ---------- vine swinging ----------
  // Touch a vine in mid-air and you catch it where you touched. You then swing as a pendulum
  // around the vine's top: ← → pump the swing, jump lets go and flings you along the swing's
  // current motion (plus a little lift), ↓ just lets go. The rope bends between its top and your hands.
  const SW = { keep: 0.85, reach: 20, pump: 1100, damp: 0.25, maxAngle: 2.2, boostY: 360, boostX: 1.1, maxFling: 900, regrab: 0.35, hands: 0.3 };
  function tryGrab() {
    if (me.swing || me.vineCd > 0 || me.ground || me.cling > 0) return;
    const hx = me.x + me.w / 2, hy = me.y + me.h * SW.hands;
    for (const v of L.vines) {
      if (v.mheld >= 0) continue;   // the monkey has this one
      // catch the rope where it actually is right now (it sways and gets pushed around)
      const lx = hx - v.px;
      let hit = false;
      for (let k = 1; k <= v.n && !hit; k++) {
        const a = v.pts[k - 1], b = v.pts[k], ex = b.x - a.x, ey = b.y - a.y;
        const u = clamp(((lx - a.x) * ex + (hy - a.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
        const dx = lx - (a.x + ex * u), dy = hy - (a.y + ey * u);
        hit = dx * dx + dy * dy < SW.reach * SW.reach && hy > 30;
      }
      if (hit) {
        const len = Math.hypot(lx, hy), th = Math.atan2(lx, hy);
        // keep all the speed we arrived with: it becomes swing speed, in the direction we were heading
        const along = me.vx * Math.cos(th) - me.vy * Math.sin(th);
        const dirn = Math.abs(me.vx) > 30 ? Math.sign(me.vx) : (Math.sign(along) || me.face);
        const om = dirn * Math.hypot(me.vx, me.vy) * SW.keep / len;
        me.swing = { v, len, th, om };
        secret('vine');
        v.held = clamp(Math.round(len / v.seg), 1, v.n);   // the rope point the hands hold
        me.airJumps = P.airJumps; me.cling = 0; me.wall = 0; me.lock = 0;
        return;
      }
    }
  }
  function swingStep(dt, dir) {
    const s = me.swing;
    // pendulum: gravity pulls it back to hanging straight down; ← → push along the swing
    const alpha = -(P.g / s.len) * Math.sin(s.th) + dir * SW.pump * Math.cos(s.th) / s.len;
    s.om = (s.om + alpha * dt) * (1 - SW.damp * dt);
    s.th += s.om * dt;
    if (Math.abs(s.th) > SW.maxAngle) { s.th = Math.sign(s.th) * SW.maxAngle; s.om = 0; }
    const hx = s.v.px + s.len * Math.sin(s.th), hy = s.len * Math.cos(s.th);
    me.x = hx - me.w / 2; me.y = hy - me.h * SW.hands;
    const vt = s.om * s.len;
    me.vx = vt * Math.cos(s.th); me.vy = -vt * Math.sin(s.th);
    if (dir) me.face = dir; else if (Math.abs(me.vx) > 20) me.face = Math.sign(me.vx);
    me.ground = false; me.on = null;
  }
  function letGo(launch) {
    const s = me.swing;
    if (!s) return;
    me.swing = null;
    me.vineCd = SW.regrab;
    me.fling = false;
    s.v.held = -1;   // the rope swings free again
    if (launch) {
      me.vx *= SW.boostX; me.vy -= SW.boostY;
      const sp = Math.hypot(me.vx, me.vy);   // a big swing is a big leap, not a slingshot across the room
      if (sp > SW.maxFling) { me.vx *= SW.maxFling / sp; me.vy *= SW.maxFling / sp; }
      me.lock = 0.15; me.wj = true;   // let the fling carry before steering and the speed cap kick in
      me.fling = true;                // and keep its momentum through the air (see step)
      squishJump(0.9);
    }
  }

  addEventListener('keydown', e => {
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) { setMuted(!SET.muted); return; }
    if (!L) return;   // a key pressed before the first level has loaded
    if (TREE.open && e.code === 'Escape') { treeOpen(false); return; }
    if (fallG) {   // falling: arrows steer, Esc leaves
      if (e.code === 'Escape') leaveFall();
      if (GAME_KEYS.includes(e.code)) e.preventDefault();
      keys[e.code] = true;
      return;
    }
    if (zoomOpen) {
      if (['Escape', 'Space', 'Enter'].includes(e.code)) { e.preventDefault(); closeZoom(); }
      else if (['ArrowRight', 'KeyD'].includes(e.code)) { e.preventDefault(); stepZoom(1); }
      else if (['ArrowLeft', 'KeyA'].includes(e.code)) { e.preventDefault(); stepZoom(-1); }
      return;
    }
    if (paused) { if (e.code === 'Escape') { if (!techDoc.hidden) openTechDoc(false); else if (infoOpen()) hideInfo(); else toggleList(false); } return; }
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') tapDir(1);
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') tapDir(-1);
    if (JUMP.includes(e.code)) pressJump();
    else if (UP.includes(e.code)) pressUp();
    else if (ENTER.includes(e.code) && L.near) go(L.near);
    else if (DOWN.includes(e.code)) pressDown();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  // On-screen buttons. Every finger is tracked on its own (so you can run and jump at once), and a
  // finger can slide from one button to the other on the same pad without lifting (◀ to ▶ turns
  // you round; sliding onto ▲ jumps). Sliding into the gap between buttons keeps the last one held.
  const touchBtn = {}, touchCount = {}, fingerKey = new Map();   // fingerKey: pointerId → the key it holds
  document.querySelectorAll('#touch button').forEach(b => { touchBtn[b.dataset.k] = b; touchCount[b.dataset.k] = 0; });
  function touchPress(k) {
    if (touchCount[k]++ === 0) {
      touch[k] = true; touchBtn[k].classList.add('on');
      if (k === 'r') tapDir(1);
      if (k === 'l') tapDir(-1);
      if (k === 'j') pressJump();
      if (k === 'd') pressDown();
    }
  }
  function touchRelease(k) {
    if (touchCount[k] > 0 && --touchCount[k] === 0) { touch[k] = false; touchBtn[k].classList.remove('on'); }
  }
  document.querySelectorAll('#touch .pad').forEach(pad => {
    const btnAt = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const b = el && el.closest && el.closest('#touch button[data-k]');
      return b && pad.contains(b) ? b.dataset.k : null;
    };
    pad.addEventListener('pointerdown', e => {
      const b = e.target.closest && e.target.closest('button[data-k]');
      if (!b) return;
      e.preventDefault();
      try { pad.setPointerCapture(e.pointerId); } catch (err) {}   // keep getting this finger's moves
      fingerKey.set(e.pointerId, b.dataset.k);
      touchPress(b.dataset.k);
    });
    pad.addEventListener('pointermove', e => {
      const was = fingerKey.get(e.pointerId);
      if (!was) return;
      const now = btnAt(e);
      if (now && now !== was) { fingerKey.set(e.pointerId, now); touchPress(now); touchRelease(was); }
    });
    const lift = e => {
      const k = fingerKey.get(e.pointerId);
      if (k) { fingerKey.delete(e.pointerId); touchRelease(k); }
    };
    pad.addEventListener('pointerup', lift); pad.addEventListener('pointercancel', lift);
    pad.addEventListener('lostpointercapture', lift);
  });

  // ---------- the floating stick (phones) ----------
  // Put a thumb down anywhere and a stick appears under it. Push left or right to run (it answers at
  // once, and turns you round as soon as you push the other way); the ring follows your thumb if you
  // push past its edge, so turning never needs a long drag back. Drag down to head-dive (in the air)
  // or drop through (on a word); drag up at a door to go in. Jumping is the jump button. A touch that
  // doesn't move is still a tap, so doors, paintings and screenshots open as before.
  const STICK = { r: 46, dead: 9, down: 26, up: 30, start: 8, turn: 10 };
  const stick = { id: null, dir: 0 };
  const stickEl = document.getElementById('stick'), knobEl = stickEl.querySelector('.knob');
  function stickDown(e) {
    Object.assign(stick, { id: e.pointerId, ax: e.clientX, ay: e.clientY, x0: e.clientX, y0: e.clientY, dir: 0, ext: undefined, moved: false, downArmed: true, upArmed: true });
    stickEl.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    knobEl.style.transform = '';
    stickEl.hidden = false;
  }
  viewport.addEventListener('pointermove', e => {
    if (e.pointerId !== stick.id || paused) return;
    const x = e.clientX, y = e.clientY;
    if (!stick.moved) {
      if (Math.hypot(x - stick.x0, y - stick.y0) < STICK.start) return;
      stick.moved = true;
      try { viewport.setPointerCapture(e.pointerId); } catch (err) {}
    }
    let dx = x - stick.ax, dy = y - stick.ay;
    const d = Math.hypot(dx, dy);
    if (d > STICK.r) {   // past the edge: the ring slides along after your thumb
      stick.ax = x - dx / d * STICK.r; stick.ay = y - dy / d * STICK.r;
      dx = x - stick.ax; dy = y - stick.ay;
      stickEl.style.transform = `translate(${stick.ax}px, ${stick.ay}px)`;
    }
    knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    // turning round: once you're pushing one way, coming back just a little from your furthest point
    // flips you (the stick re-centres just behind your thumb), however far out you'd pushed
    if (stick.dir > 0) stick.ext = Math.max(stick.ext ?? x, x); else if (stick.dir < 0) stick.ext = Math.min(stick.ext ?? x, x);
    if (stick.dir && (stick.dir > 0 ? x < stick.ext - STICK.turn : x > stick.ext + STICK.turn)) {
      stick.ax = x + stick.dir * (STICK.dead + 3); dx = x - stick.ax;
      stickEl.style.transform = `translate(${stick.ax}px, ${stick.ay}px)`;
      knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    }
    const nd = dx > STICK.dead ? 1 : dx < -STICK.dead ? -1 : 0;
    if (nd !== stick.dir) stick.ext = x;
    if (nd && nd !== stick.dir) tapDir(nd);   // two quick pushes the same way sprints, like double-tapping a key
    stick.dir = nd;
    touch.d = dy > STICK.down;
    if (dy > STICK.down && stick.downArmed) { stick.downArmed = false; pressDown(); }
    else if (dy < STICK.down * 0.45) stick.downArmed = true;
    if (dy < -STICK.up && stick.upArmed) { stick.upArmed = false; if (L.near && !busy && !racing()) go(L.near); }
    else if (dy > -STICK.up * 0.45) stick.upArmed = true;
  });
  const stickUp = e => {
    if (e.pointerId !== stick.id) return;
    if (stick.moved) { swipe.justMoved = true; setTimeout(() => { swipe.justMoved = false; }, 0); }   // a drag isn't a tap
    stick.id = null; stick.dir = 0; touch.d = false;
    stickEl.hidden = true;
  };
  addEventListener('pointerup', stickUp);
  addEventListener('pointercancel', stickUp);
  addEventListener('blur', () => { stick.id = null; stick.dir = 0; touch.d = false; stickEl.hidden = true; });

  // Swiping the screen (a finger, or dragging the mouse) moves the character. Drag left or right and
  // he runs that way for as long as you hold; turn the drag around and he turns too. Flick quickly
  // and he dashes a moment after you let go. Swipe up to jump (swipe up again in the same drag for
  // the double jump, or to leap off a wall you're clinging to); swipe down to drop through. Running
  // into a screenshot's side while swiping clings to it, just like holding an arrow key into it.
  // A press that barely moves is a click (doors, paintings, screenshots), not a swipe.
  const swipe = { id: null, dir: 0, moved: false, justMoved: false, flick: 0 };
  // small thresholds so he answers the finger right away (in screen px)
  const SWIPE = { start: 8, turn: 8, jump: 26, drop: 40, flickMs: 260, flickHold: 0.32 };
  viewport.addEventListener('pointerdown', e => {
    // a new press always starts a fresh swipe (so a release we never saw can't leave one stuck)
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (e.pointerType === 'touch' && TOUCH) { stickDown(e); return; }   // a finger on a phone: the floating stick
    Object.assign(swipe, { id: e.pointerId, x0: e.clientX, y0: e.clientY, ext: e.clientX, low: e.clientY, high: e.clientY, t0: performance.now(), dir: 0, moved: false, flick: 0 });
  });
  viewport.addEventListener('pointermove', e => {
    if (e.pointerId !== swipe.id || paused) return;
    const x = e.clientX, y = e.clientY;
    if (!swipe.moved) {
      if (Math.hypot(x - swipe.x0, y - swipe.y0) < SWIPE.start) return;
      swipe.moved = true;
      try { viewport.setPointerCapture(e.pointerId); } catch (err) {}
    }
    // left / right: run toward the drag; a drag that comes back far enough turns you round
    if (swipe.dir === 0) { if (Math.abs(x - swipe.x0) > SWIPE.start) { swipe.dir = Math.sign(x - swipe.x0); swipe.ext = x; tapDir(swipe.dir); } }
    else if (swipe.dir > 0) { if (x > swipe.ext) swipe.ext = x; else if (x < swipe.ext - SWIPE.turn) { swipe.dir = -1; swipe.ext = x; } }
    else { if (x < swipe.ext) swipe.ext = x; else if (x > swipe.ext + SWIPE.turn) { swipe.dir = 1; swipe.ext = x; } }
    // up: jump (again for the double jump); down: drop through. Each needs a fresh stretch of drag,
    // measured from the lowest (for a jump) or highest (for a drop) point since the last one.
    if (y > swipe.low) swipe.low = y;
    if (y < swipe.high) swipe.high = y;
    if (y < swipe.low - SWIPE.jump) { pressJump(); swipe.low = swipe.high = y; }
    else if (y > swipe.high + SWIPE.drop) { pressDown(); swipe.low = swipe.high = y; }
  });
  const endSwipe = e => {
    if (e.pointerId !== swipe.id) return;
    if (swipe.moved) {
      // a quick flick keeps running a moment after you let go
      if (swipe.dir && performance.now() - swipe.t0 < SWIPE.flickMs) swipe.flick = SWIPE.flickHold;
      else swipe.dir = 0;
      swipe.justMoved = true; setTimeout(() => { swipe.justMoved = false; }, 0);   // the click that follows isn't one
    } else swipe.dir = 0;
    swipe.id = null; swipe.moved = false;
  };
  // the release can land anywhere (over the top bar, the on-screen buttons, outside the window)
  addEventListener('pointerup', endSwipe);
  addEventListener('pointercancel', endSwipe);
  addEventListener('blur', () => { swipe.id = null; swipe.dir = 0; swipe.moved = false; swipe.flick = 0; });
  // how the swipe steers this frame (-1, 0, 1); a flick runs out on its own
  function swipeDir(dt) {
    if (swipe.id === null && swipe.flick > 0) { swipe.flick -= dt; if (swipe.flick <= 0) swipe.dir = 0; }
    return swipe.dir;
  }

  // Sprint: tap a direction twice quickly while on the ground and you run 1.4x as fast for as long as
  // you hold it, jumps included (the extra speed carries through the air). Let go or turn round and
  // you're back to normal. Works with the arrow keys / A D, the on-screen ◀ ▶, and two quick swipes.
  let lastTap = { dir: 0, t: -1e9 };
  function tapDir(d) {
    const now = performance.now();
    if (lastTap.dir === d && now - lastTap.t < P.tapGap * 1000 && me.ground && !me.swing && !busy) {
      me.sprint = d;
      dust(me.x + me.w / 2 - d * 8, me.y + me.h, 7);   // a kick of dust as you take off
    }
    lastTap = { dir: d, t: now };
  }

  const held = (list) => list.some(k => keys[k]);

  // ---------- physics ----------
  function step(dt) {
    const sd = stick.id !== null ? stick.dir : swipeDir(dt);   // the stick (or a mouse swipe) steers like an arrow key
    const dir = ((held(['ArrowRight', 'KeyD']) || touch.r || sd > 0) ? 1 : 0) - ((held(['ArrowLeft', 'KeyA']) || touch.l || sd < 0) ? 1 : 0);
    const jumpHeld = held(JUMP) || held(UP) || touch.j;
    // a drag steers like a stick: the moment it points somewhere new, he's already going that way
    // (on the ground straight to half speed; in the air the old momentum is mostly cut)
    if (sd && sd !== me.lastSd && !me.swing && !me.roll && !me.flop && me.lock <= 0) {
      if (me.ground) me.vx = sd * Math.max(Math.abs(me.vx) * (Math.sign(me.vx) === sd ? 1 : 0.35), P.max * 0.55);
      else if (Math.sign(me.vx) !== sd) me.vx *= 0.3;
      me.face = sd;
    }
    me.lastSd = sd;
    // shaking left-right-left-right in the technical room throws the cap off
    if (dir && dir !== me.shakeLast && !busy && isTech()) {
      if (me.shakeLast) {
        const now = performance.now();
        me.shakes = (me.shakes || []).filter(s => now - s < 1100);
        me.shakes.push(now);
        if (me.shakes.length >= 5) { me.shakes = []; startCapOff(); }
      }
      me.shakeLast = dir;
    }

    bobStep(dt);
    me.vineCd -= dt;
    if (me.swing) { swingStep(dt, dir); return; }

    me.lock -= dt;
    if (me.sprint && dir !== me.sprint) me.sprint = 0;   // let go or turned round: back to normal speed
    const top = me.sprint ? P.max * P.sprint : P.max;
    const speedBefore = Math.abs(me.vx);
    const clinging = me.cling > 0 && me.wall !== 0;
    if (clinging) me.aimT += dt;

    if (clinging) {
      me.vx = 0;
      me.face = -me.wall;                 // look out, away from the wall
    } else if (dir && me.lock <= 0) {
      const a = me.ground ? P.acc : P.air;
      const turning = Math.sign(me.vx) === -dir ? 1.8 : 1;
      me.vx += dir * a * turning * dt;
      me.face = dir;
    } else if (me.ground) {
      const f = P.fric * dt;
      me.vx = Math.abs(me.vx) <= f ? 0 : me.vx - Math.sign(me.vx) * f;
    } else if (me.lock <= 0 && !(me.fling && Math.abs(me.vx) > top)) {   // a vine fling isn't slowed by air drag
      me.vx *= 1 - 1.2 * dt;
    }
    // a wall jump can launch you past top speed; ease back down instead of snapping
    if (me.lock <= 0) {
      // over top speed (a fling or a wall jump) eases back down; a vine fling keeps most of its speed
      // until you land, so letting go at the bottom of a big swing carries you a long way
      const cap = Math.max(top, speedBefore - (me.fling && !me.ground ? 220 : 1400) * dt);
      me.vx = clamp(me.vx, -cap, cap);
    }

    if (me.plunge) {
      const pl = me.plunge;
      pl.t += dt;
      if (pl.t >= P.plungeHang && !pl.go) { pl.go = true; me.vy = P.plungeVy; }
      me.vx = me.face * pl.vx + (dir && dir !== me.face ? dir * 120 : 0);   // committed: only a little steer back
      if (pl.go) { pl.trail = (pl.trail || 0) - dt; if (pl.trail <= 0) { pl.trail = 0.035; plungeTrail(); } }
    }
    if (me.flop) {   // face down on the floor: skid to a stop, lie there a moment, then get up
      me.flop.t += dt;
      if (me.flop.t >= 0.75 || !me.ground) endFlop();
    }
    if (me.roll) {
      const r = me.roll;
      r.t += dt;
      // the roll ends when it's done, or if you jump, walk off an edge or bump into something
      if (r.t >= r.T || !me.ground || me.vy < 0 || (r.t > 0.03 && Math.abs(me.vx) < 40)) endRoll();
      else {
        const k = r.t / r.T;
        me.vx = r.dir * r.v * (1 - 0.45 * k * k);   // holds its speed early on, then eases off
        r.puff = (r.puff || 0) - dt; if (r.puff <= 0) { r.puff = 0.06; kickDust(0.9); }
      }
    }
    me.coyote = me.ground ? P.coyote : me.coyote - dt;
    if (me.ground || clinging) { me.airJumps = P.airJumps; me.plungeRefilled = false; me.fling = false; }
    me.buffer -= dt;
    me.drop -= dt;

    if (me.buffer > 0 && me.coyote > 0) {
      const from = surface() || me.lastSurf;   // (coyote time: the ledge you just ran off)
      me.vy = -P.jump; me.buffer = 0; me.coyote = 0; me.ground = false; me.on = null;
      squishJump(1, from);
    }

    // short hop when you let go early (not for wall jumps: you launched with an arrow, not the jump key)
    if (me.vy >= 0) me.wj = false;
    const grav = (me.vy < 0 && !jumpHeld && !me.wj) ? P.g * 2.4 : P.g;
    me.vy = me.plunge ? (me.plunge.go ? Math.min(me.vy + P.g * 1.6 * dt, P.plungeMax) : me.vy)
      : Math.min(me.vy + grav * dt, clinging ? P.slide : P.fall);

    // walk off one side, come back on the other (the camera shifts with you, so it's seamless)
    me.x += me.vx * dt;
    if (me.x < 0) { me.x += L.width; cam += L.width; }
    else if (me.x >= L.width) { me.x -= L.width; cam -= L.width; }

    // paintings have solid sides
    const prevX = me.x - me.vx * dt;
    for (const s of solids) {
      if (me.y + me.h > s.y + 1 && me.y < s.y + s.h - 1 && me.x + me.w > s.x && me.x < s.x + s.w) {
        if (prevX + me.w <= s.x + 1) me.x = s.x - me.w;
        else if (prevX >= s.x + s.w - 1) me.x = s.x + s.w;
        else me.x = (me.x + me.w / 2 < s.x + s.w / 2) ? s.x - me.w : s.x + s.w;
        me.vx = 0;
      }
    }

    const prevBottom = me.y + me.h, prevTop = me.y;
    const impact = me.vy;
    me.y += me.vy * dt;
    const bottom = me.y + me.h;
    const wasGround = me.ground;
    me.ground = false;
    me.on = null;

    // jumping up into the underside of a painting takes you into it
    if (me.vy < 0) {
      for (const s of solids) {
        if (me.x + me.w > s.x + 2 && me.x < s.x + s.w - 2 && prevTop >= s.y + s.h - 0.5 && me.y < s.y + s.h) {
          me.y = s.y + s.h; me.vy = 0;
        }
      }
    }

    if (bottom >= GROUND) {
      me.y = GROUND - me.h; me.vy = 0; me.ground = true;
    } else if (me.vy >= 0) {
      let best = null;
      for (const p of platforms) {
        if (me.drop > 0 && !p.solid) continue;
        if (me.x + me.w > p.x + 3 && me.x < p.x + p.w - 3 && prevBottom <= p.y + 0.5 && bottom >= p.y) {
          if (!best || p.y < best.y) best = p;
        }
      }
      if (best) { me.y = best.y - me.h; me.vy = 0; me.ground = true; me.on = best; }
    }

    // are we pressed against a painting's side? holding toward it makes us cling
    me.wall = 0;
    if (!me.ground) {
      for (const s of solids) {
        if (me.y + me.h > s.y + 4 && me.y < s.y + s.h - 4) {
          if (Math.abs(me.x + me.w - s.x) < 1.5) me.wall = 1;
          else if (Math.abs(me.x - (s.x + s.w)) < 1.5) me.wall = -1;
        }
      }
    }
    if (!me.wall) me.cling = 0;
    else if (dir === me.wall) { if (me.cling <= 0) me.aimT = 0; me.cling = P.grace; }
    else me.cling -= dt;

    tryGrab();
    if (!busy && !racing() && warpTouched()) { startWarpIn(); return; }
    if (!busy && !racing() && ladderTouched()) { startClimb(false); return; }
    if (!busy && !racing() && capTouched()) { startCapOn(); return; }   // mid-race you run straight past it

    // jumping into a painting pulls you in (only while rising, so dropping past one while
    // hopping between islands doesn't send you into its game by accident)
    if (me.vy < 0) for (const h of holes) {
      if (racing()) break;   // mid-race, a missed jump never dives you into a painting
      if (me.x + me.w > h.x + 6 && me.x < h.x + h.w - 6 && me.y + me.h > h.y + 6 && me.y < h.y + h.h - 6) { startDive(h); break; }
    }

    // shot sideways out of a portal: you come down in a roll or a flop
    if (me.tumble && (clinging || me.swing)) me.tumble = null;
    if (me.tumble && me.ground && !wasGround) {
      const dirT = me.tumble.dir; me.tumble = null;
      dust(me.x + me.w / 2, me.y + me.h, 9);
      if (Math.random() < 0.5) { squishLand(0.8); startRoll(dirT, Math.abs(me.pa || 0), Math.abs(me.vx)); }
      else startFlop(dirT);
    }
    // landing from a fast vine fling: roll with it and carry the speed along the ground
    if (me.fling && me.ground && !wasGround && !me.plunge && Math.abs(me.vx) > P.max * 1.25) {
      me.fling = false;
      dust(me.x + me.w / 2, me.y + me.h, 9);
      startRoll(Math.sign(me.vx), 0, Math.abs(me.vx) * 0.95);
    }
    const slam = !!(me.plunge && me.plunge.go && me.ground);
    const diveDrop = slam ? me.y - me.plunge.y0 : 0;   // how far the dive fell before it hit
    if (me.plunge && (me.ground || clinging || me.swing)) me.plunge = null;   // a dive ends on landing, a wall or a vine
    if (slam && Math.abs(me.vx) < 150) {
      // barely moving sideways: no roll, he just lands on his feet in a mini squat (like holding ↓)
      squishLand(0.6);
      dust(me.x + me.w / 2, me.y + me.h, 9);
      me.pa = 0; me.squatT = 0.3;
    } else if (slam) {
      squishLand(1);
      dust(me.x + me.w / 2, me.y + me.h, 13);
      // he hits head-first and tucks into a forward roll, carrying the dive's speed along the ground
      startRoll(me.face, P.plungeAngle, Math.abs(me.vx), diveDrop);   // how fast you were going, how far you dove
    } else if (me.ground && !wasGround && impact > 200) {
      const k = Math.min(1, (impact - 200) / 900);
      squishLand(k);
      dust(me.x + me.w / 2, me.y + me.h, k > 0.6 ? 9 : 5);   // hard landings kick up a wider puff
    }
    if (me.ground && Math.abs(me.vx) > 70) learnStep(Math.abs(me.vx) * dt, 0);
    // footsteps: one every ~44px of ground covered while running (a sprint just makes them come faster)
    if (me.ground) {
      me.lastSurf = surface();
      if (!wasGround) { me.stepD = 0; if (impact > 60 && impact <= 200) SND.fx('step', me.lastSurf); }   // a soft little landing
      else if (!me.roll && !me.flop && Math.abs(me.vx) > 70) {
        me.stepD = (me.stepD || 0) + Math.abs(me.vx) * dt;
        if (me.stepD > 44) { me.stepD = 0; SND.fx('step', me.lastSurf); }
      } else me.stepD = 30;   // starting off from standing: the first step comes almost at once
    }
    if (me.ground && !wasGround && impact > 120 && me.on && me.on.el.classList.contains('island')) {
      rockBurst(me.on.el, me.x + me.w / 2, me.y + me.h, Math.min(1, impact / 1100));
    }
  }

  // Landing on a rock island (any time, race or not): chips of its rock burst out from under your
  // feet in arcs, and the island gives a little thud. Harder landings (k → 1) throw more, further.
  function rockBurst(isl, x, y, k) {
    const col = getComputedStyle(isl).getPropertyValue('--chip').trim();
    const n = 7 + Math.round(k * 7), push = 0.6 + k;
    for (let i = 0; i < n; i++) {
      const c = mk('i', 'chip', root), side = i % 2 ? 1 : -1;
      c.style.left = (x - 3) + 'px'; c.style.top = (y - 4) + 'px';
      c.style.setProperty('--chip', col);
      c.style.setProperty('--dx', (side * (14 + Math.random() * 60 * push)).toFixed(1) + 'px');
      c.style.setProperty('--up', (-(16 + Math.random() * 38 * push)).toFixed(1) + 'px');
      c.style.setProperty('--down', (24 + Math.random() * 44).toFixed(1) + 'px');
      c.style.setProperty('--r', (Math.random() * 540 - 270).toFixed(0) + 'deg');
      c.style.setProperty('--s', (4 + Math.random() * 5).toFixed(1) + 'px');
      c.style.setProperty('--t', (0.5 + Math.random() * 0.3).toFixed(2) + 's');
      setTimeout(() => c.remove(), 900);
    }
    isl.classList.remove('thud'); void isl.offsetWidth; isl.classList.add('thud');
    clearTimeout(isl._thud); isl._thud = setTimeout(() => isl.classList.remove('thud'), 360);
  }
  // running dust: soft puffs left behind his heels that drift back, rise and fade
  function kickDust(k, skid) {
    const back = skid ? me.face : -me.face;       // a skid sprays forward, ahead of the turn
    const n = skid ? 2 : 1 + (k > 0.8 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const d = mk('i', 'dust run', root);
      const sz = 5 + Math.random() * 4 * k;
      d.style.width = d.style.height = sz.toFixed(1) + 'px';
      d.style.left = (me.x + me.w / 2 + back * (me.w * 0.3) - sz / 2) + 'px';
      d.style.top = (me.y + me.h - sz * 0.8) + 'px';
      d.style.setProperty('--dx', (back * (10 + Math.random() * 14 * k)).toFixed(1) + 'px');
      d.style.setProperty('--dy', (-(4 + Math.random() * 8 * k)).toFixed(1) + 'px');
      setTimeout(() => d.remove(), 560);
    }
  }
  function dust(x, y, n = 5) {
    for (let i = 0; i < n; i++) {
      const d = mk('i', 'dust', root);
      d.style.left = (x - 3) + 'px'; d.style.top = (y - 6) + 'px';
      d.style.setProperty('--dx', ((i - (n - 1) / 2) * (n > 5 ? 12 : 9)) + 'px');
      setTimeout(() => d.remove(), 460);
    }
  }

  // ---------- camera ----------
  const CAM_LEAD = 0.42, CAM_LOOK = 50;   // the ninja sits 42% of the way across, the view a bit ahead of him
  function resize() {
    // fit the world's height, but on a phone held upright fit ~600px of its width instead, so the
    // name (about 520px) fits across the screen with a little room either side
    scale = Math.min(innerHeight / H, innerWidth / 600);
    offY = Math.max(0, (innerHeight - H * scale) / 2);
    below.style.height = Math.ceil(offY + 1) + 'px';
  }
  function camTarget() {
    return me.x + me.w / 2 - (innerWidth / scale) * CAM_LEAD + me.face * CAM_LOOK;
  }
  addEventListener('resize', resize);

  // ---------- main loop ----------
  let last = performance.now(), standing = null;
  function frame(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;

    if (fallG) { if (!paused) updateFall(dt); drawFall(); requestAnimationFrame(frame); return; }   // the warp's fall takes over
    if (warpIn) updateWarpIn(dt);
    if (warpOut) updateWarpOut(dt);
    if (portalOut) updatePortal(dt);
    if (!paused && !busy) step(dt / 2);
    if (!paused && !busy) step(dt / 2);
    if (!paused && walkers.length) updateWalkers(dt);
    if (!paused && monkey) { updateMonkey(dt / 2); updateMonkey(dt / 2); }
    if (!paused && !busy && race) raceStep(dt);
    if (!paused && !document.hidden) traceStep(dt);
    if (dive) updateDive(dt);
    if (emerge) updateEmerge(dt);
    if (climb && !climb.done) updateClimb(dt);
    if (!paused && L.sliders) atticStep(dt);
    if (L.vines.length) updateVines(dt, now / 1000);

    // which door are we in front of? Standing at it, or anywhere in front of it in mid-air (then ↑
    // goes in instead of the double jump). The door is 118px tall, standing on its floor.
    const cx = me.x + me.w / 2;
    const feet = me.y + me.h;
    const near = !busy && !me.swing && !racing() ? L.doors.find(d => cx > d.x + 4 && cx < d.x + d.w - 4 && feet > d.floor - 118 && feet < d.floor + 4) || null : null;
    if (near !== L.near) {
      if (L.near) L.near.el.classList.remove('near');
      if (near) near.el.classList.add('near');
      L.near = near;
    }

    // light up the word under your feet
    const on = me.on ? me.on.el : null;
    if (on !== standing) { standing && standing.classList.remove('stood'); on && on.classList.add('stood'); standing = on; }

    // squash & stretch springs back
    // Squash & stretch on a springy, slightly under-damped body, so it jiggles like jelly. Holding ↓ on
    // the ground squats (wide and low, feet planted); falling fast stretches it a little.
    if (!dive && !(emerge && !emerge.landed) && !warpIn && !warpOut) {
      me.squatT = (me.squatT || 0) - dt;
      const squat = ((held(DOWN) || touch.d) || me.squatT > 0) && me.ground && !me.swing && !busy;
      let tx = 1, ty = 1;
      if (me.landHold > 0) { me.landHold -= dt; tx = me.landX; ty = me.landY; me.svx = me.svy = 0; }   // the landing squash, held a beat
      else if (squat) { tx = JELLY.squatX; ty = JELLY.squatY; }
      else if (!me.ground && !me.swing) { const f = Math.min(1, Math.abs(me.vy) / P.fall); tx = 1 - 0.08 * f; ty = 1 + 0.14 * f; }
      const h = Math.min(dt, 1 / 30);
      me.svx = (me.svx || 0) + ((tx - me.sx) * JELLY.k - (me.svx || 0) * JELLY.c) * h; me.sx += me.svx * h;
      me.svy = (me.svy || 0) + ((ty - me.sy) * JELLY.k - (me.svy || 0) * JELLY.c) * h; me.sy += me.svy * h;
      me.el.classList.toggle('squat', squat);
    }
    const isClinging = me.cling > 0 && me.wall !== 0;
    me.el.classList.toggle('cling', isClinging);
    me.el.classList.toggle('sprint', !!me.sprint && Math.abs(me.vx) > P.max + 20);
    aimEl.classList.toggle('on', isClinging);
    if (isClinging) {
      aimEl.style.transform = `translate(${me.x + me.w / 2 - me.wall * 6}px, ${me.y + me.h * 0.4}px) scaleX(${-me.wall})`;
      aimLine.setAttribute('transform', `rotate(${-aimAngle()})`);
    }
    // Running: little feet cycle under him (stride speed follows running speed), he bobs with each
    // step and leans into the run, and the scarf's tail streams behind and flaps. In the air the feet
    // tuck up and the tail trails.
    const speedK = clamp(Math.abs(me.vx) / P.max, 0, 1);
    const running = me.ground && !me.swing && !busy && Math.abs(me.vx) > 25;
    if (running) {
      const was = me.runPh || 0;
      me.runPh = was + Math.abs(me.vx) * dt * 0.055;
      // each footfall kicks a little puff of dust up behind him (only once he's really moving)
      if (Math.floor(me.runPh / Math.PI) !== Math.floor(was / Math.PI) && speedK > 0.45) kickDust(speedK);
    }
    // turning around at speed skids: a spray of dust off the leading foot
    if (me.ground && !me.swing && !busy && Math.abs(me.vx) > P.max * 0.5 && Math.sign(me.vx) !== me.face) {
      me.skidT = (me.skidT || 0) - dt;
      if (me.skidT <= 0) { me.skidT = 0.05; kickDust(0.8, true); }
    }
    const ph = me.runPh || 0, air = !me.ground && !me.swing && !isClinging;
    const bob = running ? -Math.abs(Math.sin(ph)) * 3.5 * speedK : 0;
    const lean = running ? me.face * 7 * speedK : 0;
    if (me.feet) {
      me.feet.forEach((ft, i) => {
        const s = i ? Math.PI : 0;
        const fx = running ? Math.sin(ph + s) * 5 * speedK : air ? (i ? 2 : -2) : 0;
        const fy = running ? -Math.max(0, Math.cos(ph + s)) * 4.5 * speedK : air ? -4 : 0;
        ft.style.transform = `translate(${fx.toFixed(1)}px, ${fy.toFixed(1)}px)`;
      });
      const flap = running ? -10 * speedK + Math.sin(ph * 2) * 14 * speedK
        : air ? clamp(me.vy / P.fall, -1, 1) * -30 : Math.sin(performance.now() / 600) * 4;
      me.tail.style.transform = `rotate(${flap.toFixed(1)}deg) scaleX(${(0.7 + 0.6 * Math.max(speedK, air ? 0.6 : 0)).toFixed(2)})`;
    }
    const tilt = (me.swing ? -me.swing.th * 57.3 * 0.7   // lean along the vine
      : (me.ground || isClinging) ? lean : clamp(me.vx / P.max, -1, 1) * 8 + portalSpin()) + warpSpin();
    // head dive: tip head-first (a little during the hang, all the way once he shoots down); after a
    // slam he stays head-down for a blink, then swings upright. He turns about his middle.
    me.el.classList.toggle('rolling', !!me.roll);
    if (me.flop) {   // flat on his face
      me.pa = (me.pa || 0) + (me.flop.dir * 90 - (me.pa || 0)) * Math.min(1, dt * 30);
    } else if (me.tumble) {   // shot sideways: flying flat like a missile, nose a little down as he drops
      const tgt = me.tumble.dir * (75 + clamp(me.vy / 900, -0.3, 0.4) * 40);
      me.pa = (me.pa || 0) + (tgt - (me.pa || 0)) * Math.min(1, dt * 16);
    } else if (me.roll) {   // rolling: turns over in step with the ground it covers, like a ball
      const r = me.roll, tt = Math.min(r.t, r.T);
      const f = (tt - 0.15 * tt * tt * tt / (r.T * r.T)) / (0.85 * r.T);   // share of the roll's distance covered
      me.pa = r.dir * (r.a0 + (r.end - r.a0) * f);
    } else {
      const pTarget = me.plunge ? me.face * (me.plunge.vx ? P.plungeAngle : 175) * (me.plunge.go ? 1 : 0.3) : 0;   // straight down: fully upside down
      me.pa = (me.pa || 0) + (pTarget - (me.pa || 0)) * Math.min(1, dt * (me.plunge ? 22 : 14));
    }
    // turning about his middle; lying sideways he's shorter than he is tall, so drop him onto the floor
    const sink = me.ground ? (me.h - me.w) / 2 * Math.abs(Math.sin(me.pa * Math.PI / 180)) : 0;
    const spin = Math.abs(me.pa) > 0.5 ? `translate(0px, ${(sink - me.h / 2).toFixed(1)}px) rotate(${me.pa.toFixed(1)}deg) translate(0px, ${me.h / 2}px) ` : '';
    me.el.style.transform = `translate(${me.x}px, ${(me.y + bob).toFixed(2)}px) ${spin}rotate(${tilt}deg) scale(${me.face * me.sx}, ${me.sy})`;

    if (dive || emerge) {
      // dive: zoom in on the painting, following the ninja as he goes over the lip.
      // emerge: start zoomed in on the painting and pull back as he comes out of it.
      if (emerge) cam += (camTarget() - cam) * Math.min(1, dt * 6);
      const k = dive ? ease(Math.min(1, dive.t / 0.8))
        : 1 - ease(Math.min(1, Math.max(0, emerge.t - EMERGE.grow * 0.5) / (EMERGE.grow * 0.5 + EMERGE.drop + EMERGE.zoomOut)));
      const z = 1 + (DIVE.zoom - 1) * k, vs = scale * z;
      const h = (dive || emerge).h, fx = (me.x + me.w / 2) * 0.5 + (h.x + h.w / 2) * 0.5, fy = (me.y + me.h / 2) * 0.5 + (h.y + h.h / 2) * 0.5;
      // where the focus point sits on screen without zoom, slid toward screen centre as we zoom
      const sx0 = (fx - cam) * scale, sy0 = fy * scale + offY;
      const sx = sx0 + (innerWidth / 2 - sx0) * k, sy = sy0 + (innerHeight / 2 - sy0) * k;
      const tx = sx - fx * vs, ty = sy - fy * vs;
      world.style.transform = `translate(${tx}px, ${ty}px) scale(${vs})`;
    } else {
      cam += (camTarget() - cam) * Math.min(1, dt * 6);
      world.style.transform = `translate(${-cam * scale}px, ${offY}px) scale(${scale})`;
    }

    requestAnimationFrame(frame);
  }

  // ---------- click a screenshot to zoom in ----------
  // The big view opens under the top bar (which stays on top) and the room stays visible
  // behind a light veil. It grows out of the screenshot you clicked; ← → steps through the room's others.
  const zoomEl = document.getElementById('zoom');
  const zoomImg = zoomEl.querySelector('img'), zoomCap = zoomEl.querySelector('figcaption');
  let zoomOpen = false, zoomList = [], zoomAt = 0;
  const zoomables = () => [...root.querySelectorAll('.pic.solid img')].map(im => ({ src: im.getAttribute('src'), cap: im.alt }));
  function showZoom(i, from) {
    zoomAt = (i + zoomList.length) % zoomList.length;
    const z = zoomList[zoomAt];
    zoomImg.src = z.src; zoomImg.alt = z.cap;
    zoomCap.textContent = z.cap;
    zoomImg.style.transition = 'none';
    if (from) {
      // start exactly over the clicked screenshot, then grow into place
      zoomImg.style.transform = 'none';
      const to = zoomImg.getBoundingClientRect();
      if (to.width) {
        const s = from.width / to.width;
        zoomImg.style.transform = `translate(${from.left + from.width / 2 - (to.left + to.width / 2)}px, ${from.top + from.height / 2 - (to.top + to.height / 2)}px) scale(${s})`;
      }
    } else zoomImg.style.transform = 'scale(.94)';
    zoomImg.getBoundingClientRect();
    zoomImg.style.transition = '';
    zoomImg.style.transform = 'none';
  }
  function openZoom(pic) {
    if (busy || dive || zoomOpen) return;
    zoomList = zoomables();
    const src = pic.querySelector('img').getAttribute('src');
    const i = Math.max(0, zoomList.findIndex(z => z.src === src));
    zoomOpen = true; paused = true;
    for (const k in keys) keys[k] = false;
    zoomEl.hidden = false;
    const go = () => { zoomEl.classList.add('on'); showZoom(i, pic.getBoundingClientRect()); };
    const im = new Image(); im.src = src;
    if (im.complete) go(); else { zoomImg.src = src; im.onload = im.onerror = go; }
  }
  function closeZoom() {
    zoomOpen = false; paused = false;
    zoomEl.classList.remove('on');
    setTimeout(() => { if (!zoomOpen) zoomEl.hidden = true; }, 200);
  }
  function stepZoom(d) { if (zoomList.length > 1) showZoom(zoomAt + d); }
  // Clicking things in the world: a door takes you through it, a painting dives you into its game,
  // and a room's screenshot zooms in. (A drag that moved the character isn't a click.)
  world.addEventListener('click', e => {
    if (swipe.justMoved) return;
    const canGo = !busy && !paused && !dive && !racing();
    const dEl = e.target.closest('.door');
    if (dEl) { const d = L.doors[+dEl.dataset.door]; if (d && canGo) go(d); return; }
    const art = e.target.closest('.pic.painting');
    if (art) { const h = holes[+art.dataset.art]; if (h && canGo) startDive(h); return; }
    const pic = e.target.closest('.pic.solid');
    if (pic && pic.querySelector('img')) openZoom(pic);
  });
  zoomEl.addEventListener('click', closeZoom);
  addEventListener('hashchange', () => { if (zoomOpen) closeZoom(); });

  // ---------- text view (for visitors who'd rather not move the character) ----------
  const list = document.getElementById('list');
  function toggleList(show) {
    if (zoomOpen) closeZoom();
    paused = show;
    if (show) hideInfo();   // always open on the project list
    list.hidden = !show;
    for (const k in keys) keys[k] = false;
  }
  document.getElementById('list-btn').addEventListener('click', e => { e.currentTarget.blur(); toggleList(true); });
  document.getElementById('list-close').addEventListener('click', () => toggleList(false));
  document.getElementById('list-name').textContent = S.name;
  {   // contact links under the name: LinkedIn, Resume (downloads), email (copies)
    const row = mk('div', 'list-contacts', null);
    if (S.linkedin) { const a = mk('a', 'list-contact', row); a.href = S.linkedin; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'LinkedIn ↗'; }
    if (S.resume) { const a = mk('a', 'list-contact', row); a.href = S.resume; a.download = 'Maxwell_Chow_Resume.pdf'; a.textContent = 'Resume ↓'; }
    if (S.email) { const a = mk('a', 'list-contact', row); a.textContent = S.email; copyNote(a, S.email); }
    document.getElementById('list-name').after(row);
  }
  // Projects, under the contact line: each name opens that project's info slide (still in the text
  // view), and the button beside it opens the live build straight away.
  const listHome = document.getElementById('list-home'), listInfo = document.getElementById('list-info');
  const meta = (p) => [p.year, ...(p.tags || [])].join(' · ');
  function playButton(p, parent, cls) {
    if (!p.url) { mk('span', 'list-nobuild ' + cls, parent).textContent = 'no live build yet'; return; }
    const b = mk('a', 'list-play ' + cls, parent);
    b.href = p.url; b.textContent = (p.verb || 'visit') + ' ↗';
    b.setAttribute('aria-label', `${p.verb || 'visit'} ${p.title}`);
  }
  const ul = document.getElementById('list-items');
  S.projects.forEach(p => {
    const li = mk('li', '', ul);
    li.style.setProperty('--c', p.color);
    const head = mk('div', 'list-head', li);
    const name = mk('button', 'list-title', head); name.type = 'button'; name.textContent = p.title;
    name.addEventListener('click', () => showInfo(p));
    playButton(p, head, 'small');
    mk('div', 'meta', li).textContent = meta(p);
    mk('p', '', li).textContent = p.short || p.blurb;
  });
  // Settings, under the projects: the same three as the attic, as plain controls (music and effects
  // 0–8, shake on/off). Changing them here or in the attic changes both.
  const listSet = {};
  {
    mk('h2', 'list-section', listHome).textContent = 'settings';
    const box = mk('div', 'list-settings', listHome);
    for (const [key, label] of [['music', 'music'], ['sfx', 'sound effects']]) {
      const row = mk('label', 'list-set', box);
      mk('span', 'nm', row).textContent = label;
      const r = mk('input', '', row); r.type = 'range'; r.min = 0; r.max = 8; r.step = 1;
      const v = mk('span', 'val', row);
      r.addEventListener('input', () => { SET[key] = clampN(r.value); if (SET.muted) setMuted(false); saveSet(); SND.levels(); syncListSettings(); syncAtticSettings(); });
      listSet[key] = { r, v };
    }
    const row = mk('label', 'list-set', box);
    mk('span', 'nm', row).textContent = 'screen shake';
    const c = mk('input', '', row); c.type = 'checkbox';
    const v = mk('span', 'val', row);
    c.addEventListener('change', () => { SET.shake = c.checked; saveSet(); syncListSettings(); syncAtticSettings(); });
    listSet.shake = { c, v };
    mk('p', 'list-set-note', box).textContent = 'or climb the ladder to the attic and set them in the game. screen shake is only in the warp tunnel for now.';
  }
  function syncListSettings() {
    for (const k of ['music', 'sfx']) { listSet[k].r.value = SET[k]; listSet[k].v.textContent = SET[k] ? SET[k] + ' / 8' : 'off'; }
    listSet.shake.c.checked = !!SET.shake; listSet.shake.v.textContent = SET.shake ? 'on' : 'off';
  }
  // the attic's sliders and button follow changes made in the text view
  function syncAtticSettings() {
    if (!L || !L.sliders) return;
    for (const sl of L.sliders) { sl.x = sl.x0 + SET[sl.key] * sl.step; paintSlider(sl); }
    if (L.shakeBtn) paintShake(L.shakeBtn);
  }
  syncListSettings();

  // A project's info slide: name, year and tags, the full description, a play button, and its screenshots.
  function showInfo(p) {
    listInfo.innerHTML = '';
    listInfo.style.setProperty('--c', p.color);
    const back = mk('button', 'list-back', listInfo); back.type = 'button'; back.textContent = '← all projects';
    back.addEventListener('click', hideInfo);
    mk('div', 'meta', listInfo).textContent = meta(p);
    mk('h2', 'list-info-title', listInfo).textContent = p.title;
    mk('p', 'list-info-blurb', listInfo).textContent = p.blurb;
    playButton(p, listInfo, 'big');
    const shots = [{ src: p.image, cap: p.title, portrait: p.portrait }, ...(p.shots || [])].filter(s => s.src);
    if (shots.length) {
      const g = mk('div', 'list-shots', listInfo);
      shots.forEach(s => {
        const f = mk('figure', s.portrait ? 'portrait' : '', g);
        const im = mk('img', '', f); im.src = s.src; im.alt = s.cap; im.loading = 'lazy';
        mk('figcaption', '', f).textContent = s.cap;
      });
    }
    listHome.hidden = true; listInfo.hidden = false;
    list.scrollTop = 0;
    back.focus();
  }
  function hideInfo() {
    listInfo.hidden = true; listHome.hidden = false;
    list.scrollTop = 0;
  }
  const infoOpen = () => !listInfo.hidden;

  // ---------- the warp: "more soon." → an endless fall → a project's info page ----------
  // Touch "more soon." at the end of the hub and the ninja is pulled into it. You then fall down a
  // cosmic tunnel, seen from just behind, steering ← ↑ ↓ → across the whole screen. Crystal shards,
  // each belonging to one of the projects, start as specks far ahead and grow as they rush at you.
  // They come in walls with a gap (ringed in gold) to steer through; the further you fall, the closer
  // the walls and the tighter the gaps. Touch a shard and you're sent to its project's info page,
  // where a portal opens in the floor and shoots you out — the deeper you got, the bigger the launch.
  const FG = {
    W: 1000,                // tunnel width (world units) at the ninja's depth; height follows the screen
    zn: 300, far: 7200,     // the ninja's depth, and how far ahead shards appear
    speed0: 950, speedMax: 1700,
    spacing0: 1500, spacingMin: 520,     // distance between walls
    gap0: 300, gapMin: 105,              // radius of the way through
    density0: 0.35, density1: 1,         // how full a wall is
    hardAt: 70000,                       // distance at which it's as hard as it gets (700 m)
    cell: 210, r: 96, ninjaR: 24,
    // threading a gold ring: a burst of speed (stacking, easing off) and points that grow with a combo
    ringBoost: 0.4, boostMax: 1.0, boostDecay: 0.9, ringBonus: 25, comboMax: 5,
    acc: 3400, max: 720, drag: 5,
    // the camera: trails after the ninja (eases a share of the way toward him, a beat late), banks into
    // turns like a body leaning as it falls, and shudders a little with the speed
    follow: 0.62, followRate: 3, bank: 0.09, shake: 1.6,
    // the camera rides above and behind the ninja, looking down the tunnel over the back of his head:
    // he sits this share of the screen height below the middle, and the tunnel's heart stays centred
    lift: 0.17,
    // speed changes the perspective: the faster you fall (boost included), the closer the camera
    // creeps in behind you while keeping you the same size, so the far end of the tunnel stretches
    // away and everything near rushes past bigger. `dolly` is how far in it gets at full speed (a share
    // of your depth), and the camera rises a little too (`liftMax`)
    dolly: 0.38, liftMax: 0.24,
    // how much of the tunnel's width fills the screen (under 1: the camera stands back, so whole rings
    // and the tunnel's edges stay in view even low down)
    view: 0.78,
    // hitting a boulder: the world stops, the camera zooms in on it, the ninja dives into its surface
    // as it ripples like water, then a white flash and you land on its project
    hitZoom: 2.4, hitDive: 0.5, hitFlash: 0.8, hitLeave: 1.1,
    tiers: [100, 280, 520, 850],         // score needed for launch 2, 3, 4 and 5
    // loose boulders drifting through the space between the walls: one every `rockGap` of depth
    // (closer together as it gets harder), sized r × 0.35–2, wandering at up to `rockDrift` px/s
    rockGap0: 620, rockGapMin: 240, rockSize: [0.35, 2], rockDrift0: 70, rockDrift1: 240
  };
  let fallG = null, warpIn = null, fallCv = null, fctx = null, fdpr = 1;
  const fallStick = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 }, FALL_STICK = 60;   // touch steering in the fall
  const lerp = (a, b, t) => a + (b - a) * t;

  // "more soon." at the end of the hub: touching it starts the warp
  function warpTouched() {
    const w = L.warp;
    // only the sign itself counts: walking along the floor underneath it doesn't pull you in
    return w && me.x + me.w > w.x + 10 && me.x < w.x + w.w - 10 && me.y + me.h > w.y && me.y < w.y + w.h;
  }
  // The vortex: three spiral arms that twist slowly around "more soon.", and spin up into a whirl
  // that wrings space when it takes you in or spits you back out.
  function vortexSVG() {
    const arms = [0, 1, 2].map(i => {
      let d = '';
      for (let k = 0; k <= 48; k++) {        // a spiral arm: radius grows as it winds outward
        const u = k / 48, a = i * 2.094 + u * 5.2, r = 8 + 104 * Math.pow(u, 1.25);
        d += (k ? ' L' : 'M') + (120 + Math.cos(a) * r).toFixed(1) + ' ' + (120 + Math.sin(a) * r * 0.78).toFixed(1);
      }
      return `<path d="${d}"/>`;
    }).join('');
    return `<svg width="240" height="240" viewBox="0 0 240 240"><g class="arms">${arms}</g><g class="arms b">${arms}</g></svg>`;
  }
  let warpOut = null;
  const warpSpin = () => warpIn ? 900 * ease(Math.min(1, warpIn.t / 0.7))
    : warpOut ? -900 * (1 - ease(Math.min(1, warpOut.t / 0.85))) : 0;
  function startWarpIn() {
    SND.fx('warp');
    secret('warp');
    busy = true;
    const w = L.warp;
    w.vortex.classList.add('active');
    warpIn = { t: 0, x0: me.x, y0: me.y, tx: w.x + w.w / 2 - me.w / 2, ty: w.y + w.h / 2 - me.h / 2 };
  }
  function updateWarpIn(dt) {
    const s = warpIn;
    s.t += dt;
    // twisted in: spiralling toward the centre, spinning faster and shrinking to nothing
    const q = Math.min(1, s.t / 0.7), e = ease(q), a = q * 12, r = 46 * (1 - e);
    me.x = s.x0 + (s.tx - s.x0) * e + Math.cos(a) * r;
    me.y = s.y0 + (s.ty - s.y0) * e + Math.sin(a) * r * 0.78;
    me.sx = me.sy = Math.max(0.02, 1 - e);
    if (s.t > 0.55) fade.classList.remove('off');
    if (s.t > 0.85) { warpIn = null; L.warp.vortex.classList.remove('active'); startFall(); }
  }
  // Escaping the fall: back in the hub, the vortex whirls up and spits the ninja out, spinning and
  // growing as he spirals free, and he hops down to land just left of the sign.
  function startWarpOut() {
    const w = L.warp;
    busy = true;
    w.vortex.classList.add('active');
    const cx = w.x + w.w / 2 - me.w / 2, cy = w.y + w.h / 2 - me.h / 2;
    warpOut = { t: 0, cx, cy, tx: w.x - 70, ty: GROUND - me.h };
    me.x = cx; me.y = cy; me.vx = me.vy = 0; me.sx = me.sy = 0.02; me.face = -1;
    me.ground = false; me.on = null;
  }
  function updateWarpOut(dt) {
    const s = warpOut;
    s.t += dt;
    const q = Math.min(1, s.t / 0.85), e = ease(q), a = (1 - q) * 12, r = 46 * e * (1 - e) * 4;
    me.x = s.cx + (s.tx - s.cx) * e + Math.cos(a) * r * 0.5;
    me.y = s.cy + (s.ty - s.cy) * q * q - Math.sin(Math.PI * q) * 70 + Math.sin(a) * r * 0.3;
    me.sx = me.sy = 0.02 + 0.98 * e;
    if (q >= 1) {
      warpOut = null;
      me.x = s.tx; me.y = s.ty; me.vy = 0; me.ground = true;
      squishLand(0.7); dust(me.x + me.w / 2, me.y + me.h, 7);
      setTimeout(() => L.warp && L.warp.vortex.classList.remove('active'), 250);
      busy = false;
    }
  }

  function fallSize() {
    fdpr = Math.min(2, devicePixelRatio || 1);
    fallCv.width = innerWidth * fdpr; fallCv.height = innerHeight * fdpr;
    if (fallG) fallG.H = FG.W * innerHeight / innerWidth;
  }
  function startFall() {
    if (!fallCv) {
      fallCv = mk('canvas', '', document.body); fallCv.id = 'fallgame';
      fctx = fallCv.getContext('2d');
      addEventListener('resize', () => fallG && fallSize());
      // Touch: the tunnel covers the on-screen buttons, so you steer by dragging. Put a finger down
      // anywhere and drag: the ninja pushes that way, harder the further you drag (a virtual stick).
      // A tap on the ✕ in the top-right corner leaves.
      fallCv.addEventListener('pointerdown', e => {
        if (!fallG) return;
        e.preventDefault();
        if (e.clientX > innerWidth - 64 && e.clientY < 64) { leaveFall(); return; }
        if (fallStick.id !== null) return;
        Object.assign(fallStick, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
        try { fallCv.setPointerCapture(e.pointerId); } catch (er) {}
      });
      fallCv.addEventListener('pointermove', e => {
        if (e.pointerId !== fallStick.id) return;
        let dx = (e.clientX - fallStick.x0) / FALL_STICK, dy = (e.clientY - fallStick.y0) / FALL_STICK;
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        fallStick.dx = dx; fallStick.dy = dy;
      });
      const stickUp = e => { if (e.pointerId === fallStick.id) fallStick.id = null; };
      fallCv.addEventListener('pointerup', stickUp);
      fallCv.addEventListener('pointercancel', stickUp);
    }
    fallStick.id = null;
    fallG = { t: 0, dist: 0, x: 0, y: 0, vx: 0, vy: 0, H: 600, waves: [], stars: [], gx: 0, gy: 0, crash: null, sy: 1,
              boost: 0, bonus: 0, combo: 0, camx: 0, camy: 0, roll: 0, persp: 0, ringsHit: 0, pops: [], flashes: [] };
    fallSize();
    const G = fallG;
    for (let i = 0; i < 160; i++) G.stars.push({ x: rand(-1.4, 1.4) * FG.W, y: rand(-1.4, 1.4) * G.H, z: rand(60, FG.far), c: Math.random() < 0.3 ? 1 : 0 });
    for (let z = 2600; z < FG.far; z += FG.spacing0) addWave(z);
    G.rocks = []; G.rockAt = FG.far;
    for (let z = 2300; z < FG.far; z += FG.rockGap0) addRock(z);
    fallCv.hidden = false;
    requestAnimationFrame(() => fade.classList.add('off'));
  }
  // a loose boulder anywhere across the tunnel, drifting and tumbling; it can be any size
  function addRock(z) {
    const G = fallG, H = G.H, f = clamp((G.dist + z - FG.zn) / FG.hardAt, 0, 1);
    const r = FG.r * rand(FG.rockSize[0], FG.rockSize[1]) * (Math.random() < 0.15 ? 1.4 : 1);   // now and then a real boulder
    const sp = lerp(FG.rockDrift0, FG.rockDrift1, f), a = rand(0, 6.28);
    G.rocks.push({ z, r, x: rand(-0.5, 0.5) * FG.W, y: rand(-0.5, 0.5) * H, vx: Math.cos(a) * sp * rand(0.4, 1), vy: Math.sin(a) * sp * rand(0.4, 1),
                   p: S.projects[Math.floor(Math.random() * S.projects.length)], rot: rand(0, 6.28), spin: rand(-1.6, 1.6),
                   shape: Array.from({ length: 7 }, () => rand(0.68, 1.18)) });
  }
  function addWave(z) {
    const G = fallG, H = G.H;
    const f = clamp((G.dist + z - FG.zn) / FG.hardAt, 0, 1);
    const gapR = lerp(FG.gap0, FG.gapMin, f), density = lerp(FG.density0, FG.density1, f);
    const speed = lerp(FG.speed0, FG.speedMax, f), spacing = lerp(FG.spacing0, FG.spacingMin, f);
    // the next gap is always within reach of the last one
    const reach = FG.max * (spacing / (speed * (1 + FG.boostMax))) * 0.75;   // reachable even at full boost
    G.gx = clamp(G.gx + rand(-reach, reach), -FG.W / 2 + gapR + 20, FG.W / 2 - gapR - 20);
    G.gy = clamp(G.gy + rand(-reach, reach), -H / 2 + gapR + 20, H / 2 - gapR - 20);
    const shards = [];
    for (let cx = -FG.W / 2 - FG.cell / 2; cx <= FG.W / 2 + FG.cell / 2; cx += FG.cell) {
      for (let cy = -H / 2 - FG.cell / 2; cy <= H / 2 + FG.cell / 2; cy += FG.cell) {
        if (Math.random() > density) continue;
        const x = cx + rand(-0.3, 0.3) * FG.cell, y = cy + rand(-0.3, 0.3) * FG.cell, r = FG.r * rand(0.5, 1.5);
        if (Math.hypot(x - G.gx, y - G.gy) < gapR + r * 0.9) continue;   // keep the way through clear
        const p = S.projects[Math.floor(Math.random() * S.projects.length)];
        shards.push({ x, y, r, p, rot: rand(0, 6.28), spin: rand(-0.8, 0.8), shape: Array.from({ length: 6 }, () => rand(0.7, 1.15)) });
      }
    }
    G.waves.push({ z, gx: G.gx, gy: G.gy, gapR, shards });
  }

  // did (or would) the ninja go through this wall's gold ring? His middle has to be inside the
  // ring's band (a little give past its middle line), the same test the aim marker shows
  const inRing = (w, G) => Math.hypot(G.x - w.gx, G.y - w.gy) < w.gapR - 2;
  function updateFall(dt) {
    const G = fallG;
    G.t += dt;
    if (G.crash) {                                // a shard hit: zoom in, dive into it, white flash, then off to its page
      G.crash.t += dt;
      if (G.crash.t > FG.hitLeave && !G.crash.left) {
        G.crash.left = true;
        const sc = fallScore(G), tier = 1 + FG.tiers.filter(v => sc >= v).length;
        try { sessionStorage.setItem('portal', JSON.stringify({ slug: G.crash.p.slug, tier, m: Math.round(G.dist / 100), score: sc })); } catch (e) {}
        fade.classList.remove('off');
        setTimeout(() => { fallCv.hidden = true; fallG = null; location.hash = '#/p/' + G.crash.p.slug; }, 380);
      }
      return;
    }
    G.boost *= Math.exp(-dt / FG.boostDecay);
    for (const q of G.pops) q.t += dt;
    for (const q of G.flashes) q.t += dt;
    G.pops = G.pops.filter(q => q.t < 0.9); G.flashes = G.flashes.filter(q => q.t < 0.5);
    const f = clamp(G.dist / FG.hardAt, 0, 1), speed = lerp(FG.speed0, FG.speedMax, f) * (1 + G.boost);
    // steering in the plane across the tunnel
    // keys give full push; a drag on the screen gives as much push as you drag (up to FALL_STICK px)
    let dx = ((held(['ArrowRight', 'KeyD']) || touch.r) ? 1 : 0) - ((held(['ArrowLeft', 'KeyA']) || touch.l) ? 1 : 0);
    let dy = ((held(['ArrowDown', 'KeyS']) || touch.d) ? 1 : 0) - ((held(['ArrowUp', 'KeyW', 'Space']) || touch.j) ? 1 : 0);
    if (!dx && fallStick.id !== null && Math.abs(fallStick.dx) > 0.12) dx = fallStick.dx;
    if (!dy && fallStick.id !== null && Math.abs(fallStick.dy) > 0.12) dy = fallStick.dy;
    G.vx = dx ? clamp(G.vx + dx * FG.acc * dt, -FG.max, FG.max) : G.vx * Math.max(0, 1 - FG.drag * dt);
    G.vy = dy ? clamp(G.vy + dy * FG.acc * dt, -FG.max, FG.max) : G.vy * Math.max(0, 1 - FG.drag * dt);
    const bx = FG.W / 2 - 40, by = G.H / 2 - 40;
    G.x = clamp(G.x + G.vx * dt, -bx, bx); G.y = clamp(G.y + G.vy * dt, -by, by);
    // everything rushes toward you
    const dz = speed * dt;
    G.dist += dz;
    for (const s of G.stars) { s.pz = s.z; s.z -= dz * 1.4; if (s.z < 40) { s.z += FG.far; s.pz = s.z; s.x = rand(-1.4, 1.4) * FG.W; s.y = rand(-1.4, 1.4) * G.H; } }
    for (const w of G.waves) {
      const before = w.z;
      w.z -= dz;
      for (const s of w.shards) s.rot += s.spin * dt;
      if (before > FG.zn && w.z <= FG.zn) {        // the wall reaches the ninja: did he find the gap?
        for (const s of w.shards) {
          if (Math.hypot(s.x - G.x, s.y - G.y) < s.r * 0.72 + FG.ninjaR) { G.crash = { t: 0, p: s.p, s, z: w.z }; SND.fx('hit'); buzz([40, 50, 70]); break; }
        }
        // threaded the gold ring? speed burst, points, and the combo climbs; missing it resets the combo
        if (!G.crash && inRing(w, G)) {
          G.combo = Math.min(FG.comboMax, G.combo + 1);
          if (G.combo === FG.comboMax) secret('combo');
          const pts = FG.ringBonus * G.combo;
          G.bonus += pts; G.ringsHit++; SND.fx('ring', G.combo); buzz(15);
          G.boost = Math.min(FG.boostMax, G.boost + FG.ringBoost);
          G.pops.push({ t: 0, text: '+' + pts + (G.combo > 1 ? '  ×' + G.combo : '') });
          G.flashes.push({ t: 0 });
        } else if (!G.crash) G.combo = 0;
      }
    }
    G.waves = G.waves.filter(w => w.z > 40);
    const bxR = FG.W / 2, byR = G.H / 2;
    for (const r of G.rocks) {
      const before = r.z;
      r.z -= dz; r.rot += r.spin * dt;
      r.x += r.vx * dt; r.y += r.vy * dt;
      if (Math.abs(r.x) > bxR) { r.x = Math.sign(r.x) * bxR; r.vx *= -1; }
      if (Math.abs(r.y) > byR) { r.y = Math.sign(r.y) * byR; r.vy *= -1; }
      if (!G.crash && before > FG.zn && r.z <= FG.zn && Math.hypot(r.x - G.x, r.y - G.y) < r.r * 0.72 + FG.ninjaR) { G.crash = { t: 0, p: r.p, s: r, z: r.z }; SND.fx('hit'); buzz([40, 50, 70]); }
    }
    G.rocks = G.rocks.filter(r => r.z > 40);
    G.rockAt -= dz;
    if (G.rockAt <= FG.far - lerp(FG.rockGap0, FG.rockGapMin, f)) { addRock(FG.far); G.rockAt = FG.far; }
    const last = G.waves[G.waves.length - 1];
    if (!last || last.z < FG.far - lerp(FG.spacing0, FG.spacingMin, f)) addWave((last ? last.z : FG.far) + lerp(FG.spacing0, FG.spacingMin, f));
    G.sy += ((1 + Math.min(0.12, Math.abs(G.vy) / FG.max * 0.12)) - G.sy) * Math.min(1, dt * 10);
    const ease = Math.min(1, dt * FG.followRate);
    G.camx += (G.x * FG.follow - G.camx) * ease;
    G.camy += (G.y * FG.follow - G.camy) * ease;
    G.roll += ((RM ? 0 : -G.vx / FG.max * FG.bank) - G.roll) * Math.min(1, dt * 4);
    // how fast it feels, 0 (the start) to 1 (top speed on a full boost), eased so the view breathes
    const fast = clamp((speed - FG.speed0) / (FG.speedMax * (1 + FG.boostMax) - FG.speed0), 0, 1);
    G.persp += (fast - G.persp) * Math.min(1, dt * 2.5);
  }

  function drawFall() {
    const G = fallG, c = fctx, sw = innerWidth, sh = innerHeight, base = sw / FG.W * FG.view;
    c.setTransform(fdpr, 0, 0, fdpr, 0, 0);
    // speed shudder: a pixel or two of jitter, more as you go faster or boost
    const f = clamp(G.dist / FG.hardAt, 0, 1), jit = SET.shake && !RM ? FG.shake * (0.4 + f + G.boost * 1.5) : 0;
    const camx = G.camx, camy = G.camy, cx = sw / 2 + rand(-jit, jit), cy = sh / 2 + rand(-jit, jit);
    // the camera sits `pull` behind the ninja's depth (negative: it has crept in); the ninja always
    // projects at `base`, so only how fast things grow and shrink with depth changes
    const pull = -FG.dolly * FG.zn * G.persp;
    const k = (z) => base * (FG.zn + pull) / Math.max(25, z + pull);
    const lift = sh * lerp(FG.lift, FG.liftMax, G.persp) / base;   // the camera's height above the ninja, in tunnel units
    const P2 = (x, y, z) => [cx + (x - camx) * k(z), cy + (y - camy + lift) * k(z)];
    // the deep tunnel: dark at its heart, blue-violet toward the edges
    const [vx, vy] = P2(0, 0, FG.far);
    const bg = c.createRadialGradient(vx, vy, 0, vx, vy, Math.max(sw, sh) * 0.85);
    bg.addColorStop(0, '#04030f'); bg.addColorStop(0.35, '#120d3a'); bg.addColorStop(0.75, '#231a5e'); bg.addColorStop(1, '#2f2a7a');
    c.fillStyle = bg; c.fillRect(0, 0, sw, sh);
    // bank into the turn: the whole tunnel rolls around the middle of the screen (the HUD doesn't)
    c.translate(sw / 2, sh / 2); c.rotate(G.roll); c.translate(-sw / 2, -sh / 2);
    // a hit: everything has stopped; the camera swoops in on the boulder (zooming about the spot)
    const hit = G.crash, easeO = (q) => 1 - Math.pow(1 - clamp(q, 0, 1), 3);
    let hitX = 0, hitY = 0, hitR = 0;
    if (hit) {
      const kz = base * (FG.zn - FG.dolly * FG.zn * G.persp) / Math.max(25, hit.z - FG.dolly * FG.zn * G.persp);
      const lft = sh * lerp(FG.lift, FG.liftMax, G.persp) / base;
      hitX = sw / 2 + (hit.s.x - G.camx) * kz; hitY = sh / 2 + (hit.s.y - G.camy + lft) * kz; hitR = hit.s.r * kz;
      // zoom until the boulder fills about half the screen (more for a small one), at least hitZoom
      const zEnd = clamp(0.5 * Math.min(sw, sh) / Math.max(1, hitR * 2), FG.hitZoom, 7);
      const zm = RM ? 1 : 1 + (zEnd - 1) * easeO(hit.t / 0.6);
      // ease the zoom's centre from the middle of the screen onto the boulder, then scale about it
      const fx = lerp(sw / 2, hitX, easeO(hit.t / 0.6)), fy = lerp(sh / 2, hitY, easeO(hit.t / 0.6));
      c.translate(sw / 2, sh / 2); c.scale(zm, zm); c.translate(-fx, -fy);
    }
    // stars, drawn as short streaks toward you
    for (const s of G.stars) {
      const [x1, y1] = P2(s.x, s.y, s.z), [x0, y0] = P2(s.x, s.y, Math.min(FG.far, s.pz + 120 * (1 + G.boost * 2.5)));
      const a = Math.min(1, (1 - s.z / FG.far) * 1.3);
      c.strokeStyle = s.c ? `rgba(140, 220, 255, ${a})` : `rgba(255, 255, 255, ${a * 0.8})`;
      c.lineWidth = clamp(2.2 * k(s.z) / base, 0.8, 3.5);   // capped: with the camera in close, a star right by it would be a slab
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
    // everything out there, far to near in one pass: the walls of shards with their gold ring, and
    // the loose boulders drifting between them (so a near boulder covers a far wall and the other way)
    const rock = (s, z) => {
      const kk = k(z), [x, y] = P2(s.x, s.y, z), R = s.r * kk;
      if (x < -R || x > sw + R || y < -R || y > sh + R) return;
      c.globalAlpha = clamp((FG.far - z) / 1500, 0, 1) * (z < FG.zn ? clamp(z / FG.zn, 0, 1) : 1);
      const n = s.shape.length;
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const a = s.rot + i * 2 * Math.PI / n, rr = R * s.shape[i];
        const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.75;
        i ? c.lineTo(px, py) : c.moveTo(px, py);
      }
      c.closePath();
      const g = c.createLinearGradient(x - R, y - R, x + R, y + R);
      g.addColorStop(0, '#e6dcff'); g.addColorStop(0.45, s.p.color); g.addColorStop(1, '#1b1240');
      c.fillStyle = g; c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = Math.max(1, 2.5 * kk / base); c.stroke();
      if (R > 22) {                              // close enough to read: whose page it leads to
        c.fillStyle = 'rgba(255,255,255,0.9)'; c.font = `700 ${Math.round(R * 0.42)}px Fraunces, Georgia, serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s.p.title[0], x, y);
      }
      c.globalAlpha = 1;
    };
    // the way through each wall: a solid gold ring (a band with a dark rim and a bright edge)
    const ring = (w) => {
      const kk = k(w.z), [gx, gy] = P2(w.gx, w.gy, w.z), R = w.gapR * kk, lw = Math.max(2, 16 * kk / base);
      c.globalAlpha = clamp((FG.far - w.z) / 1500, 0, 1) * (w.z < FG.zn ? clamp(w.z / FG.zn, 0, 1) : 1);
      c.strokeStyle = '#7a4a12'; c.lineWidth = lw * 1.35; c.beginPath(); c.arc(gx, gy, R, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = '#f0b43c'; c.lineWidth = lw; c.beginPath(); c.arc(gx, gy, R, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = '#ffe9a8'; c.lineWidth = Math.max(1, lw * 0.3); c.beginPath(); c.arc(gx, gy, R - lw * 0.18, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
      c.globalAlpha = 1;
    };
    const things = [];
    for (const w of G.waves) if (w.z + pull >= 60) { things.push({ z: w.z, d: () => ring(w) }); for (const s of w.shards) things.push({ z: w.z, d: () => rock(s, w.z) }); }
    for (const r of G.rocks) if (r.z + pull >= 60) things.push({ z: r.z, d: () => rock(r, r.z) });
    things.sort((a, b) => b.z - a.z);
    for (const t of things) t.d();
    // the ninja, diving, seen from just behind: a black ball, with his scarf's two tails streaming
    // up out of the top of it in the wind, rippling, and swinging away from the way he's moving
    const [nx, ny] = P2(G.x, G.y, FG.zn), u = base * 1.7;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff4f2e';
    const lean = clamp(G.vx / FG.max, -1, 1), climb = clamp(G.vy / FG.max, -1, 1);
    const R = 14 * u;
    c.save(); c.translate(nx, ny);
    if (hit) {   // diving in: he slides into the boulder's face, shrinking away into it, and is gone
      const e = easeO(hit.t / FG.hitDive);
      c.translate((hitX - nx) * e * 0.7, (hitY - ny) * e * 0.7);
      const sc = 1 - 0.9 * e; c.scale(sc, sc);
      c.globalAlpha = 1 - clamp((hit.t - FG.hitDive * 0.6) / (FG.hitDive * 0.5), 0, 1);
    }
    // the ball, seen from above and behind: the back of his head, black, a light outline, and a
    // soft sheen up top
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2);
    c.fillStyle = '#17140f'; c.fill();
    const hl = c.createRadialGradient(-R * 0.3, -R * 0.35, 0, -R * 0.3, -R * 0.35, R);
    hl.addColorStop(0, 'rgba(255,255,255,0.28)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = hl; c.fill();
    // the scarf wrapped round him: a band curving across the ball (it follows the round of his head,
    // so from up here it bows downward), clipped to the ball so it wraps out of sight at the sides
    const knotY = -R * 0.12;
    c.save(); c.clip();
    c.strokeStyle = accent; c.lineWidth = R * 0.36;
    c.beginPath(); c.ellipse(0, knotY - R * 0.55, R * 1.25, R * 0.55, 0, 0.05 * Math.PI, 0.95 * Math.PI); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1.2;   // a crease along its lower edge
    c.beginPath(); c.ellipse(0, knotY - R * 0.55, R * 1.25, R * 0.55 + R * 0.18, 0, 0.1 * Math.PI, 0.9 * Math.PI); c.stroke();
    c.restore();
    c.strokeStyle = '#f2ede3'; c.lineWidth = 2.5;
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke();
    // the two tails, tied at the knot on the back of his head and streaming up out of it in the wind,
    // rippling, swinging away from the way he's moving; they only ever go up, never round below him
    for (const [side, len, ph] of [[-1, 14, 0], [1, 10, 1.7]]) {
      const L2 = len * u * (1 + G.boost * 0.4), w0 = 4.2 * u;
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const q = i / 12;
        const wave = Math.sin(G.t * 14 + ph - q * 5) * 6 * u * q;
        // and they splay apart as they come toward us (perspective spreads them out)
        pts.push([side * 2.5 * u + (-lean * 26 * u + side * 16 * u) * q + wave * (1 + q), knotY - q * (L2 + R) + Math.max(0, climb) * 12 * u * q]);
      }
      // pinched at the knot, then widening toward the tip: the wind blows the tails back toward the
      // camera, so the further along they are, the nearer us they are and the bigger they look
      const wAt = (i) => w0 * (0.7 + 1.1 * (i / 12));
      c.beginPath();
      pts.forEach(([x, y], i) => { i ? c.lineTo(x - wAt(i), y) : c.moveTo(x - wAt(i), y); });
      for (let i = pts.length - 1; i >= 0; i--) c.lineTo(pts[i][0] + wAt(i), pts[i][1]);
      c.closePath(); c.fillStyle = accent; c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 1; c.stroke();
    }
    // the knot itself, where the band and the tails meet
    c.fillStyle = accent; c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(0, knotY, R * 0.3, R * 0.24, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
    if (hit) {
      // where he went in, the boulder's face ripples like water: rings spreading out from the spot,
      // one after another, white and the project's colour, flattened a little like the boulder
      const ex = lerp(nx, hitX, 0.7), ey = lerp(ny, hitY, 0.7);
      c.save();
      // only on the boulder's face: clip to its outline (the same shape it's drawn with)
      const hs = hit.s, hn = hs.shape.length;
      c.beginPath();
      for (let i = 0; i < hn; i++) {
        const ang = hs.rot + i * 2 * Math.PI / hn, rr = hitR * hs.shape[i];
        const px = hitX + Math.cos(ang) * rr, py = hitY + Math.sin(ang) * rr * 0.75;
        i ? c.lineTo(px, py) : c.moveTo(px, py);
      }
      c.closePath(); c.clip();
      for (let i = 0; i < 5; i++) {
        const tt = hit.t - 0.08 - i * 0.11;
        if (tt <= 0) continue;
        const rr = 6 * u + tt * hitR * 2.2, a = clamp(1 - tt / 0.75, 0, 1);
        c.lineWidth = Math.max(1.5, 5 * u * a);
        c.strokeStyle = i % 2 ? hit.p.color : `rgba(255,255,255,${(0.9 * a).toFixed(3)})`;
        c.globalAlpha = i % 2 ? a : 1;
        c.beginPath(); c.ellipse(ex, ey, rr, rr * 0.8, 0, 0, Math.PI * 2); c.stroke();
      }
      c.restore();
      // and a bright splash at the spot as he breaks the surface
      const sp = clamp(1 - Math.abs(hit.t - FG.hitDive * 0.7) / 0.18, 0, 1);
      if (sp > 0) {
        const g = c.createRadialGradient(ex, ey, 0, ex, ey, 22 * u);
        g.addColorStop(0, `rgba(255,255,255,${sp})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.beginPath(); c.arc(ex, ey, 22 * u, 0, Math.PI * 2); c.fill();
      }
    }
    // Aim marker. The camera rides above you, so a ring out ahead is drawn higher up the screen than
    // where it really is, and lining yourself up with it by eye steers you too high. So on the next
    // ring's wall, mark the spot you'd pass through if you held this line: a small cross, gold
    // inside the ring (you'll get the boost), pale outside it. Get the gold cross in the ring.
    const next = G.waves.filter(w => w.z > FG.zn).sort((a, b) => a.z - b.z)[0];
    if (next && !hit) {
      const [ax, ay] = P2(G.x, G.y, next.z), on = inRing(next, G);
      const sz = Math.max(9, 18 * k(next.z));
      c.globalAlpha = clamp((FG.far - next.z) / 1500, 0, 1);
      const cross = () => {
        c.beginPath();
        c.moveTo(ax - sz, ay); c.lineTo(ax - sz * 0.35, ay); c.moveTo(ax + sz * 0.35, ay); c.lineTo(ax + sz, ay);
        c.moveTo(ax, ay - sz); c.lineTo(ax, ay - sz * 0.35); c.moveTo(ax, ay + sz * 0.35); c.lineTo(ax, ay + sz);
        c.stroke();
      };
      // drawn over everything (even you), with a dark outline so it shows up against any rock
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(10,8,30,0.8)'; c.lineWidth = on ? 6 : 5; cross();
      c.strokeStyle = on ? '#ffd56a' : 'rgba(242,237,227,0.9)'; c.lineWidth = on ? 3 : 2.2; cross();
      c.lineCap = 'butt';
      c.beginPath(); c.arc(ax, ay, on ? 3 : 2, 0, Math.PI * 2); c.fillStyle = c.strokeStyle; c.fill();
      c.globalAlpha = 1;
    }
    // a gold burst around you for each ring threaded, and the points floating up
    for (const q of G.flashes) {
      const k2 = q.t / 0.5;
      c.strokeStyle = `rgba(255, 210, 120, ${(1 - k2).toFixed(3)})`; c.lineWidth = 6 * (1 - k2) + 1;
      c.beginPath(); c.arc(nx, ny, 40 * u * (0.4 + k2 * 2.2), 0, Math.PI * 2); c.stroke();
    }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const q of G.pops) {
      c.fillStyle = `rgba(255, 220, 140, ${Math.min(1, (0.9 - q.t) / 0.3).toFixed(3)})`;
      c.font = '900 24px Fraunces, Georgia, serif';
      c.fillText(q.text, nx, ny - 60 * u * 0.6 - q.t * 90);
    }
    c.setTransform(fdpr, 0, 0, fdpr, 0, 0);   // level again for the HUD
    // score, depth, rings, controls, and which colour goes where
    const m = Math.floor(G.dist / 100);
    c.fillStyle = '#f2ede3'; c.textAlign = 'center'; c.textBaseline = 'top';
    c.font = '900 34px Fraunces, Georgia, serif'; c.fillText(String(fallScore(G)), sw / 2, 14);
    c.font = '700 12px "JetBrains Mono", monospace'; c.fillStyle = 'rgba(255,220,140,0.9)';
    c.fillText(m + ' m  ·  ' + G.ringsHit + ' rings' + (G.combo > 1 ? '  ·  combo ×' + G.combo : '') + (G.boost > 0.05 ? '  ·  boost' : ''), sw / 2, 54);
    c.font = '500 12px "JetBrains Mono", monospace'; c.fillStyle = 'rgba(242,237,227,0.7)';
    if (TOUCH) {
      c.fillText('drag anywhere to steer', sw / 2, 74);
      c.fillText('gold rings: speed  ·  a shard: its project', sw / 2, 92);
      // the way out on a phone (there's no Esc): a ✕ in the top-right corner
      c.font = '700 22px "JetBrains Mono", monospace'; c.textAlign = 'right'; c.fillStyle = 'rgba(242,237,227,0.85)';
      c.fillText('✕', sw - 18, 18);
      c.font = '500 12px "JetBrains Mono", monospace';   // back to the small type for the colour key below
      // while steering, a little stick: where your finger went down, and which way you're pushing
      if (fallStick.id !== null) {
        c.strokeStyle = 'rgba(242,237,227,0.35)'; c.lineWidth = 2;
        c.beginPath(); c.arc(fallStick.x0, fallStick.y0, FALL_STICK, 0, Math.PI * 2); c.stroke();
        c.fillStyle = 'rgba(242,237,227,0.5)';
        c.beginPath(); c.arc(fallStick.x0 + fallStick.dx * FALL_STICK, fallStick.y0 + fallStick.dy * FALL_STICK, 14, 0, Math.PI * 2); c.fill();
      }
    } else c.fillText('← ↑ ↓ →  thread the gold rings for speed and points  ·  a shard sends you to its project  ·  esc to leave', sw / 2, 74);
    c.textAlign = 'left'; c.textBaseline = 'middle';
    S.projects.forEach((p, i) => {
      const y = sh - 22 - i * 20;
      c.fillStyle = p.color; c.fillRect(16, y - 6, 12, 12);
      c.fillStyle = 'rgba(242,237,227,0.8)'; c.fillText(p.title, 34, y);
    });
    if (G.crash && !RM) { c.fillStyle = `rgba(255,255,255,${clamp((G.crash.t - FG.hitFlash) / 0.3, 0, 1)})`; c.fillRect(0, 0, sw, sh); }
  }
  const fallScore = (G) => Math.floor(G.dist / 100) + G.bonus;   // metres fallen + ring points
  function leaveFall() {
    if (!fallG || fallG.crash) return;
    fallG = null;                              // fade out of the tunnel, then get spat back out of the vortex
    fade.classList.remove('off');
    setTimeout(() => {
      fallCv.hidden = true;
      if (L.warp) startWarpOut(); else busy = false;
      requestAnimationFrame(() => fade.classList.add('off'));
    }, 380);
  }

  // ---------- popping out of a portal on a project's page ----------
  // A flat, swirling portal opens in the floor somewhere on the page and shoots the ninja out. How far
  // you fell picks the launch: 1 pop, 2 spring, 3 flip, 4 rocket, 5 supernova.
  const LAUNCH = [
    null,
    { name: 'pop',       vy: -650,  vx: 0,   turns: 0, trail: 0,   burst: 0,  stretch: 1.25 },
    { name: 'spring',    vy: -1050, vx: 120, turns: 0, trail: 0,   burst: 6,  stretch: 1.7 },
    { name: 'flip',      vy: -1250, vx: 220, turns: 1, trail: 0,   burst: 8,  stretch: 1.45 },
    { name: 'rocket',    vy: -1420, vx: 560, turns: 2, trail: 1.1, burst: 12, stretch: 1.5 },
    { name: 'supernova', vy: -1850, vx: 280, turns: 3, trail: 1.8, burst: 26, stretch: 1.6 }
  ];
  let portalOut = null;
  function startPortal(tier, nearX) {
    const L1 = LAUNCH[clamp(tier, 1, 5)];
    const x = nearX + 170 + Math.random() * 320;
    const el = mk('div', 'portal', root);
    el.style.left = (x - 75) + 'px'; el.style.top = (GROUND - 26) + 'px';
    mk('div', 'tier', el).textContent = L1.name;
    busy = true;
    me.x = x - me.w / 2; me.y = GROUND - me.h; me.vx = me.vy = 0; me.el.style.opacity = 0;
    // half the time it fires you sideways (left or right) in a low, fast shot instead of straight up
    portalOut = { L: L1, x, el, t: 0, launched: false, dir: Math.random() < 0.5 ? -1 : 1, trailT: 0, spin: null, side: Math.random() < 0.5 };
    requestAnimationFrame(() => el.classList.add('open'));
  }
  function spark(x, y, dx, dy, big) {
    const s = mk('i', 'spark' + (big ? ' big' : ''), root);
    s.style.left = x + 'px'; s.style.top = y + 'px';
    s.style.setProperty('--dx', dx + 'px'); s.style.setProperty('--dy', dy + 'px');
    setTimeout(() => s.remove(), 900);
  }
  function updatePortal(dt) {
    const po = portalOut, L1 = po.L;
    po.t += dt;
    if (!po.launched && po.t > 0.55) {             // out you go
      po.launched = true;
      if (L1.name === 'supernova') secret('supernova');
      me.el.style.opacity = 1;
      const tier = LAUNCH.indexOf(L1);
      if (po.side) {   // a cannon shot along the floor: you'll come down in a roll or a flop
        me.vy = -(380 + tier * 45); me.vx = po.dir * (460 + tier * 110);
        me.tumble = { dir: po.dir };
      } else { me.vy = L1.vy; me.vx = L1.vx * po.dir; }
      me.face = po.dir || 1;
      me.ground = false; me.on = null; me.lock = po.side ? 0.6 : 0.35; me.wj = true;
      me.sx = 1 / Math.sqrt(L1.stretch); me.sy = L1.stretch; me.svx = me.svy = 0;
      po.spin = L1.turns && !po.side ? { t: 0, dur: 2 * Math.abs(L1.vy) / P.g * 0.85, turns: L1.turns * (po.dir || 1) } : null;
      for (let i = 0; i < L1.burst; i++) { const a = -Math.PI * (i + 0.5) / L1.burst; spark(po.x, GROUND - 12, Math.cos(a) * rand(60, 160), Math.sin(a) * rand(60, 200), L1.burst > 20); }
      busy = false;
    }
    if (po.launched) {
      if (po.spin) { po.spin.t += dt; if (po.spin.t >= po.spin.dur) po.spin = null; }
      if (L1.trail && po.t < 0.55 + L1.trail && !me.ground) {
        po.trailT -= dt;
        if (po.trailT <= 0) { po.trailT = 0.025; spark(me.x + me.w / 2, me.y + me.h / 2, rand(-14, 14), rand(-10, 18), L1.burst > 20); }
      }
      if (po.t > 1.3 && !po.closing) { po.closing = true; po.el.classList.add('close'); setTimeout(() => po.el.remove(), 500); }
      if (po.closing && !po.spin && (me.ground || po.t > 4)) portalOut = null;
    }
  }
  const portalSpin = () => portalOut && portalOut.spin ? portalOut.spin.turns * 360 * ease(Math.min(1, portalOut.spin.t / portalOut.spin.dur)) : 0;

  // ---------- secrets ----------
  // Hidden things you can find (a race won, the warp, swinging on a vine, a wall jump, catching the
  // monkey, a full ring combo, a supernova launch). The floor only ever says how many you've found,
  // never how many there are. Kept in this browser.
  const SECRET_KEY = 'pf-secrets';
  function secretsFound() { try { return JSON.parse(localStorage.getItem(SECRET_KEY)) || []; } catch (e) { return []; } }
  function secretsText() { return 'secrets found  ' + secretsFound().length; }
  let secretToast = null;
  function secret(id) {
    const got = secretsFound();
    if (got.includes(id)) return;
    got.push(id);
    try { localStorage.setItem(SECRET_KEY, JSON.stringify(got)); } catch (e) {}
    world.querySelectorAll('[data-note="secrets"]').forEach(e => { e.textContent = secretsText(); e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); });
    if (!secretToast) { secretToast = mk('div', '', document.body); secretToast.id = 'secret-toast'; }
    secretToast.textContent = 'secret found';
    secretToast.classList.remove('on'); void secretToast.offsetWidth; secretToast.classList.add('on');
  }
  // click to copy an address; says "copied" for a moment (falls back to opening the mail app)
  function copyNote(el, text) {
    el.href = 'mailto:' + text;
    el.addEventListener('click', e => {
      if (!navigator.clipboard) return;   // no clipboard: let mailto open the mail app
      e.preventDefault();
      navigator.clipboard.writeText(text).then(() => {
        const was = el.textContent;
        el.textContent = 'copied!'; el.classList.add('copied');
        setTimeout(() => { el.textContent = was; el.classList.remove('copied'); }, 1200);
      }, () => { location.href = 'mailto:' + text; });
    });
  }

  // ---------- the technical rooms: put on the graduation cap ----------
  // Each info room has a graduation cap floating near its front. Jump into it (or click it) and it
  // flies onto the ninja's head and takes you to the project's technical room (#/p/<slug>/tech):
  // a blueprint where the architecture is the level. Every part of the system is a box you can stand
  // on, wired up with arrows showing what flows between them, followed by the key engineering
  // decisions. He keeps the cap on in there. "tech doc" (top right) opens the same thing as a
  // write-up to read. The content lives in tech.js.
  const TECH = window.TECH || {};
  const AG = { colW: 400, rowY: [0, 128, 256, 384, 512], w: 290, h: 64 };   // diagram grid: rows run top (where it starts) down to the backend
  const isTech = () => /^#\/p\/[\w-]+\/tech/.test(location.hash);
  const nodeBox = (n) => ({ x: n.col * AG.colW, y: AG.rowY[n.row] || 0, w: AG.w, h: AG.h });
  // where the line between two boxes leaves one box and enters the other
  function edgeEnds(a, b) {
    const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
    const dx = bc[0] - ac[0], dy = bc[1] - ac[1];
    const t = (r) => Math.min(dx ? (r.w / 2 + 6) / Math.abs(dx) : 1e9, dy ? (r.h / 2 + 6) / Math.abs(dy) : 1e9);
    const ta = t(a), tb = t(b);
    return [ac[0] + dx * ta, ac[1] + dy * ta, bc[0] - dx * tb, bc[1] - dy * tb];
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // the architecture as SVG: arrows (and, for the tech doc, the boxes too)
  function archSVG(T, color, withBoxes) {
    const byId = {}; T.nodes.forEach(n => byId[n.id] = nodeBox(n));
    const W = Math.max(...T.nodes.map(n => nodeBox(n).x + AG.w)), Ht = Math.max(...T.nodes.map(n => nodeBox(n).y + AG.h));
    let s = `<svg class="arch" viewBox="-20 -30 ${W + 40} ${Ht + 60}" width="${W + 40}" height="${Ht + 60}" style="--c:${color}">
      <defs><marker id="ah-${color.slice(1)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10z" fill="${color}"/></marker></defs>`;
    for (const [f, to, label] of T.edges) {
      const a = byId[f], b = byId[to];
      if (!a || !b) continue;
      let [x1, y1, x2, y2] = edgeEnds(a, b);
      // two arrows between the same pair (there and back): nudge each to its own side so both show,
      // and put each one's label out on its own side too
      let lx = (x1 + x2) / 2, ly = (y1 + y2) / 2 - 7, anchor = 'middle';
      if (T.edges.some(([f2, t2]) => f2 === to && t2 === f)) {
        const len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / len * 9, ny = (x2 - x1) / len * 9;
        x1 += nx; x2 += nx; y1 += ny; y2 += ny;
        lx = (x1 + x2) / 2 + nx * 0.8; ly = (y1 + y2) / 2 + ny * 0.8 + 4;
        anchor = Math.abs(nx) < 2 ? 'middle' : nx < 0 ? 'end' : 'start';
        if (anchor === 'middle') ly += ny > 0 ? 10 : -6;
      }
      s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="3" marker-end="url(#ah-${color.slice(1)})"/>`;
      if (label) s += `<text class="edge-label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}">${esc(label)}</text>`;
    }
    if (withBoxes) for (const n of T.nodes) {
      const r = nodeBox(n);
      s += `<g class="doc-box"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="8"/>
        <text class="b-label" x="${r.x + 12}" y="${r.y + 26}">${esc(n.label)}</text>
        <text class="b-sub" x="${r.x + 12}" y="${r.y + 47}">${esc(n.sub || '')}</text></g>`;
    }
    return s + '</svg>';
  }

  // the cap floating in an info room
  function capPickup(p, x) {
    if (!TECH[p.slug]) return;
    const el = mk('div', 'cap-pickup', root);
    el.style.left = x + 'px'; el.style.top = '596px';
    el.innerHTML = capSVG() + '<span>tech ↑</span>';
    el.title = 'Put on the cap: the technical version';
    el.addEventListener('click', () => { if (!busy && !paused) startCapOn(); });
    L.cap = { el, slug: p.slug };
  }
  function capSVG() {
    return `<svg viewBox="0 0 64 44" width="64" height="44" aria-hidden="true">
      <path class="board" d="M32 2 L62 14 L32 26 L2 14 Z"/>
      <path class="crown" d="M14 19 V31 Q32 41 50 31 V19 L32 26 Z"/>
      <path class="tassel" d="M32 14 L52 18 V32"/><circle class="tassel" cx="52" cy="34" r="3"/></svg>`;
  }
  function capTouched() {
    const c = L.cap;
    if (performance.now() < (L.capReady || 0)) return false;   // just shaken off: don't snap it straight back on
    return c && c.w && me.x + me.w > c.x + 6 && me.x < c.x + c.w - 6 && me.y + me.h > c.y && me.y < c.y + c.h;
  }
  let capOn = null;
  function startCapOn() {
    if (!L.cap || capOn) return;
    busy = true;
    const c = L.cap, el = c.el;
    capOn = true;
    secret('cap');
    // the cap flies onto his head, then off to the technical room
    const dx = (me.x + me.w / 2 - 32) - c.x, dy = (me.y - 30) - c.y;
    el.classList.add('flying');
    el.style.transform = `translate(${dx}px, ${dy}px) scale(.55)`;
    setTimeout(() => { el.style.visibility = 'hidden'; me.el.classList.add('capped'); squishJump(0.5); }, 450);
    setTimeout(() => { capOn = null; swapRoom('#/p/' + c.slug + '/tech'); }, 600);
  }

  // Shake ← → ← → in the technical room (five quick turns) and the cap flies off: you're back in
  // the project's info room.
  function startCapOff() {
    const p = currentProject();
    if (!p || busy) return;
    secret('cap-off');
    me.el.classList.remove('capped');
    const c = mk('div', 'cap-flyoff', world);   // the loose cap, tumbling away behind him
    c.innerHTML = capSVG();
    c.style.left = (me.x + me.w / 2 - 24) + 'px'; c.style.top = (me.y - 22) + 'px';
    c.style.setProperty('--dx', (-me.face * rand(160, 260)).toFixed(0) + 'px');
    c.style.setProperty('--r', (-me.face * rand(500, 800)).toFixed(0) + 'deg');
    setTimeout(() => c.remove(), 1400);
    squishJump(0.6);
    swapRoom('#/p/' + p.slug);
  }

  // Switching between a project's info room and its technical room happens in place: everything in
  // the room falls off the bottom of the screen, the other room's things drop in from the top, and
  // the ninja stays right where he is (no fade, no new scene).
  let swapIn = null;
  // the loose pieces of a room: each word of its text on its own, and every other thing whole
  function roomPieces() {
    const out = [];
    world.querySelectorAll('.layer > :not(.ground)').forEach(e => {
      const words = e.classList.contains('block') && !e.classList.contains('pic') ? e.querySelectorAll(':scope > span') : [];
      if (words.length) out.push(...words); else out.push(e);
    });
    return out;
  }
  function swapRoom(hash) {
    busy = true;
    [...roomPieces(), ...world.querySelectorAll('.walker, .monkey')].forEach(e => {
      e.style.setProperty('--d', rand(0, 220).toFixed(0) + 'ms');
      e.style.setProperty('--fx', rand(-90, 90).toFixed(0) + 'px');
      e.style.setProperty('--fr', rand(-70, 70).toFixed(0) + 'deg');
      e.classList.add('fall-off');
    });
    setTimeout(() => { swapIn = { x: me.x, y: me.y, face: me.face }; location.hash = hash; }, 700);
  }
  function dropIn() {
    roomPieces().forEach(e => {
      e.style.setProperty('--d', rand(0, 380).toFixed(0) + 'ms');
      e.style.setProperty('--fr', rand(-35, 35).toFixed(0) + 'deg');
      e.classList.add('drop-in');
    });
    setTimeout(() => world.querySelectorAll('.drop-in').forEach(e => e.classList.remove('drop-in')), 1200);
  }

  // the technical room
  function buildTech(p) {
    const T = TECH[p.slug];
    deco('blueprint', 0, 0, '', false);
    door({ x: 40, label: 'info', go: () => { location.hash = '#/p/' + p.slug; } });
    const spawnX = 150;
    const tx = 240;
    // front: the stack, the name, "under the hood", and a summary whose words climb like a ladder
    const sum = text({ x: tx, bottom: 764, w: 620, size: 22, lh: 2.2, cls: 'para', text: T.summary });
    const sub = text({ x: tx + 4, y: 0, size: 15, cls: 'mono tech-sub', text: 'under the hood  ·  tech doc ↗ top right' });
    const title = text({ x: tx, y: 0, size: 92, cls: 'display', color: p.color, text: p.title });
    L.jumpTo = { here: title.querySelector('.word') };   // the top-left title's project name teleports you onto it
    sub.style.top = (sum.offsetTop - sub.offsetHeight - 10) + 'px';
    title.style.top = (sub.offsetTop - title.offsetHeight + 4) + 'px';
    const stack = text({ x: tx + 2, y: title.offsetTop - 30, size: 14, cls: 'mono', text: T.stack.join('  ·  ') });

    // the architecture: boxes to stand on, arrows for what flows between them
    const x0 = Math.max(right(sum), right(title), right(stack)) + 200;
    // the bottom row always ends just above the floor, so a shorter diagram can still be climbed from it
    const y0 = 206 + (AG.rowY.length - 1 - Math.max(...T.nodes.map(n => n.row))) * (AG.rowY[1] - AG.rowY[0]);
    text({ x: x0, y: y0 - 64, size: 15, cls: 'mono ghost', solid: false, text: 'architecture  ↓  starts at the top, works down to the backend' });
    const svgWrap = mk('div', 'arch-wrap', root);
    svgWrap.style.left = x0 + 'px'; svgWrap.style.top = y0 + 'px';
    svgWrap.innerHTML = archSVG(T, p.color, false);
    svgWrap.firstChild.style.margin = '-30px 0 0 -20px';
    let end = x0;
    for (const n of T.nodes) {
      const r = nodeBox(n);
      const b = mk('div', 'arch-box ledge', root);
      Object.assign(b.style, { left: (x0 + r.x) + 'px', top: (y0 + r.y) + 'px', width: r.w + 'px', height: r.h + 'px' });
      b.style.setProperty('--c', p.color);
      mk('b', '', b).textContent = n.label;
      mk('small', '', b).textContent = n.sub || '';
      end = Math.max(end, x0 + r.x + r.w);
    }

    // the key decisions, one sign after another
    let nx = end + 220;
    text({ x: nx, y: 300, size: 15, cls: 'mono ghost', solid: false, text: 'key decisions →' });
    T.notes.forEach((note, i) => {
      const blk = text({ x: nx, bottom: i % 2 ? 690 : 764, w: 360, size: 20, lh: 2.15, cls: 'para tech-note', text: note });
      nx = right(blk) + 140;
    });
    L.width = Math.max(nx + 200, 2400);
    L.label = `${p.title}  ·  under the hood  ·  shake ← → ← → to lose the cap  ·  the door on the left goes back`;
    return spawnX;
  }

  // the tech doc: the same architecture as a write-up to read (like the text view)
  const techDoc = document.getElementById('techdoc'), techBtn = document.getElementById('tech-btn');
  function openTechDoc(show) {
    const p = currentProject(), T = p && TECH[p.slug];
    if (show && !T) return;
    if (show) {
      document.getElementById('techdoc-body').innerHTML = `
        <div class="td-kicker">${esc(p.title)} · under the hood</div>
        <h1 style="color:${p.color}">${esc(p.title)}</h1>
        <p class="td-summary">${esc(T.summary)}</p>
        <div class="td-stack">${T.stack.map(s => `<span>${esc(s)}</span>`).join('')}</div>
        <h2>Architecture</h2>
        <div class="td-arch">${archSVG(T, p.color, true)}</div>
        <h2>Key decisions</h2>
        <ul class="td-notes">${T.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
    }
    if (zoomOpen) closeZoom();
    paused = show;
    techDoc.hidden = !show;
    for (const k in keys) keys[k] = false;
    if (show) techDoc.scrollTop = 0;
  }
  techBtn.addEventListener('click', e => { e.currentTarget.blur(); openTechDoc(true); });
  document.getElementById('techdoc-close').addEventListener('click', () => openTechDoc(false));

  // ---------- test hook ----------
  // Only with ?debug in the URL: lets an automated test hold keys and step the physics a fixed
  // number of frames, independent of the screen's refresh rate (or a hidden tab).
  if (/[?&]debug\b/.test(location.search)) {
    window.__pf = {
      me, keys, get L() { return L; }, get busy() { return busy; }, get emerge() { return emerge; }, get monkey() { return monkey; }, get fallG() { return fallG; }, get swipe() { return swipe; }, get race() { return race; }, startRace, startPortal, get portalOut() { return portalOut; },
      tick(n = 1, dt = 1 / 60) {
        for (let i = 0; i < n; i++) {
          if (!paused && !busy) { step(dt / 2); step(dt / 2); }
          if (L.vines.length) updateVines(dt, (this.t = (this.t || 0) + dt));
        }
      },
      press(code) { dispatchEvent(new KeyboardEvent('keydown', { code })); },
      release(code) { dispatchEvent(new KeyboardEvent('keyup', { code })); }
    };
  }

  // ---------- go ----------
  addEventListener('hashchange', load);
  // coming Back from a live game: rebuild the level, standing in front of the painting we dove into
  addEventListener('pageshow', e => {
    if (!e.persisted) return;
    if (leaving || dive) { load(); return; }
    fade.classList.add('off'); if (me.el) me.el.classList.remove('entering'); busy = false;
  });
  const ready = document.fonts ? document.fonts.ready : Promise.resolve();
  Promise.race([ready, new Promise(r => setTimeout(r, 1500))]).then(() => {
    load();
    requestAnimationFrame(t => { last = t; frame(t); });
  });
})();
