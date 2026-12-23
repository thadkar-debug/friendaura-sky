# Aura Sky — Interactive Real Estate Explorer

A 4-stage interactive real estate web experience built with pure HTML, CSS, Vanilla JavaScript, and a custom WebGL 360° HDRI viewer (supports native Radiance `.hdr` RGBE files as well as `.jpg`, `.png`, and `.webp` equirectangular renders).

## Exploration Flow

1. **Location Map** (`assets/drone.png`) — Aerial view with highlighted project site, elevated metro station, express highway, amenities, and animated walking routes. Click **Aura Sky** to play **Video 1**.
2. **Tower Elevation** (`assets/building.png`) — Interactive 10-floor selector synced with a right-side directory. **Booked** floors are red-highlighted with an architectural hatch overlay; **Available** floors glow green on hover. Click any floor to play **Video 2**.
3. **3D Floor Plan** (`assets/floorplan.png`) — Cutaway apartment view with clickable rooms (Living Room, Kitchen, Dining, Bedroom 1, Bedroom 2, Balcony, Bath). Clicking **Living Room** opens the **360° HDRI Viewer** directly.
4. **360° HDRI Viewer** — Pure WebGL spherical viewer with live **Exposure (EV)** slider, ACES filmic tone mapping, damped drag-to-look (mouse/touch), scroll/pinch zoom, auto-rotate, and fullscreen mode.

## Dropping In Your Videos & 360° HDRI Renders

You can attach your files in **two** ways:

### Option A — Instant Live Preview (No Code Changes)
Click **Media Setup** in the top navigation bar (or drag & drop a `.hdr` / `.jpg` / `.png` file straight onto the 360° viewer stage) to attach your videos and HDRI renders directly in the browser.

### Option B — Automatic Folder Loading
Place your files inside `aura-sky/assets/`:

```text
aura-sky/
├── assets/
│   ├── drone.png            (already added)
│   ├── building.png         (already added)
│   ├── floorplan.png        (already added)
│   ├── video1.mp4           ← Map → Building zoom video
│   ├── video2.mp4           ← Building → Floor Plan zoom video
│   └── hdri/
│       ├── living-room.hdr  ← (or .jpg / .png / .webp)
│       ├── kitchen.hdr      ← optional
│       ├── dining.hdr       ← optional
│       ├── bedroom-1.hdr    ← optional
│       ├── bedroom-2.hdr    ← optional
│       └── balcony.hdr      ← optional
```

Once you place files in those paths, list them in `assets/media-manifest.js` (e.g. `video1: 'assets/video1.mp4'`) so the app loads them automatically with zero 404 console errors. Until videos are attached, a smooth cinematic zoom transition plays automatically.

## Editing Floor Availability, Prices & Landmarks

Open `js/data.js` to customize:
- `FLOORS`: Flip `booked: true` / `false`, update `unit`, `config`, `area`, or `price`.
- `MAP_LANDMARKS`: Rename `Central Metro Station`, `Express Highway`, distances, and descriptions.
- `ROOMS`: Adjust room dimensions, descriptions, or set `directTo360: true` on any additional rooms.
