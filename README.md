# Platformer portfolio

A portfolio you play. The words and images on the page are the platforms. Each project in the hub is a painting you jump into to play it, with an **info** door beside it that leads to the project's room.

## Edit your projects
Open `projects.js`. Change `name`, `tagline`, and the `projects` list. Each project has:
- `slug`: the short id used in the URL (`#/p/slug`)
- `title`, `year`, `tags`, `blurb`: these become platforms
- `url`: the live build the painting opens (in the hub and in the room); `""` makes the painting lead to the room instead
- `image`: a screenshot path such as `images/skycast.png` (leave it empty to show a colored tile)
- `color`: the accent color for that project

Put screenshots in an `images/` folder next to `index.html`. A 16:9 or 16:10 image looks best.

## Controls
← → / A D to move · Space / W / ↑ to jump (press again in mid-air to double jump) · ↓ to drop through a platform · ↑, W or E in front of a door to go in, even in mid-air, where it wins over the double jump (Space always jumps, so it never opens a door).
Each project in the hub is a painting. Touch one from any side and you dive in: the camera zooms, you hop over the frame and drop into the canvas, and the live build opens. Every project has the same slot: a floating island (all the same width and height, 210px apart, so you can double jump from one to the next) bobbing on its own rhythm above the project's description, carrying the painting and an **info** door that goes to the project's room. Paintings only pull you in while you're jumping up into them. When you come back from a game, you come out of its painting and land just below it. In the room, the same painting and the door back to the hub stand at the front. Rooms can have scenery: Crypt Cards has rubble, BulletIn a cobblestone street and lamp post, Monka Bac a jungle (see ROOM_THEMES in game.js).
In project rooms, the screenshots are solid: jump against one and hold toward it to cling; an aim line sweeps across a 0–60° wedge, and pressing ↑ (or jump) while still holding toward the wall launches you along it. Steeper means higher. Touching a wall also refills your double jump, so you can launch off and jump once more in mid-air.
In the Monka Bac room the vines swing: touch one in mid-air to catch it, pump the swing with ← →, then jump to let go and fly along the swing (↓ just lets go). Catching a vine refills your double jump too.
On phones, on-screen buttons appear. The **text view** button shows the projects as plain text and links, for anyone who doesn't want to move the character around.

## Preview locally
```
cd platformer-portfolio
python -m http.server 8000
```
Then open http://localhost:8000. Double-clicking `index.html` also works.

## Host it (free)
It's a static site with no build step, so any static host works:
- **Netlify Drop**: go to https://app.netlify.com/drop and drag the folder in.
- **GitHub Pages**: push the folder to a repo, then go to Settings → Pages → Deploy from branch → `main` / root.
- **Vercel** or **Cloudflare Pages**: import the repo and leave the build settings empty.
