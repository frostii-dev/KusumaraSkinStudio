# Kusumara Skin Studio

[![License: MIT](https://img.shields.io/badge/License-MIT-84cc16.svg)](./LICENSE)
![React 19](https://img.shields.io/badge/React-19-61dafb.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6.svg)
![Vite](https://img.shields.io/badge/Vite-8-646cff.svg)
![Three.js](https://img.shields.io/badge/Three.js-0.188-000000.svg)

**A browser-based Minecraft Java Edition skin editor with a live 3D preview and a pixel-precise 2D UV texture editor.**

Kusumara Skin Studio runs entirely in the browser. Paint and layer 64×64 or legacy 64×32 skins, preview them on an animated 3D character, try official Minecraft capes, and export a PNG ready to upload. Projects are saved as `.kssp` files that keep every layer, mask, and adjustment.

> **Screenshot:** _Placeholder — add an application screenshot here (for example `docs/screenshot-desktop.png`)._

---

## Features

**Editing**
- **Dual-pane workspace:** a 2D UV texture editor beside a 3D character preview, joined by a resizable divider (30–70%).
- **Painting tools:** pencil, brush, pixel-perfect, eraser, bucket fill, gradient, eyedropper, and clone, plus pixel-art brushes for outlines, clusters, edge highlights, pattern stamps, noise, scatter, and palette remapping.
- **Selections:** rectangular and freeform selections with move, rotate, resize, flip, copy, cut, and paste. Transforms use nearest-neighbour resampling so pixel art stays crisp.
- **Mirror symmetry**, brush presets, and a pixel grid with UV region outlines and labels.
- **Undo and redo** across painting, transforms, and layer operations.

**Layers**
- Photoshop-style layer stack with blend modes (normal, multiply, screen, overlay, darken, lighten, additive), opacity, visibility, locking, duplication, merging, and drag-to-reorder.
- **Adjustment layers** (non-destructive): Recolor, RGB Curves, and Hue & Saturation.
- **Layer masks** on any layer, created from white, black, or the current selection.
- Isolated layer preview, and a drag-to-trash delete that can be undone.

**3D preview**
- Orbit, pan, and zoom around a Classic or Slim character, with camera presets, lighting presets, and body-part visibility.
- 14 static poses, plus idle, walk, and run animations with speed control and a turntable mode.
- Paint directly on the 3D model. Hover highlights stay in sync between the 2D and 3D views.

**Capes (preview only)**
- Gallery of 60 official Minecraft capes with search and category filters.
- Import a custom 64×32 or HD cape PNG. Capes are shown in the preview and never written into the skin.

**Import and export**
- Import a PNG file, a Minecraft Java username, or a direct skin URL, as the base skin, a new layer, or a replacement for the selected layer.
- Export a Minecraft PNG that matches the on-screen composite, including visible layers, blend modes, opacity, and masks.

**Projects**
- Save and open `.kssp` project files (lossless layers, masks, and editor settings in a ZIP archive).
- Legacy `.kusumara` files open with automatic migration.
- Autosave to browser storage, session recovery after a reload, and a list of up to 12 recent projects.

---

## Technology Stack

| Area | Technology |
| --- | --- |
| UI framework | React 19, TypeScript |
| Build tooling | Vite 8, `@vitejs/plugin-react` |
| Styling | Tailwind CSS 4 (`@tailwindcss/vite`), `tailwind-merge`, `class-variance-authority`, `clsx` |
| 3D rendering | Three.js 0.188 |
| State management | Zustand |
| Layout | `react-resizable-panels` 4 |
| Accessible primitives | Radix UI (dialog, dropdown menu, popover, select, slider, switch, tabs, tooltip) |
| Icons | lucide-react |
| Archives | fflate (`.kssp` ZIP) |
| Tests | Node's built-in test runner via `tsx` |

`@google/genai` and `express` are listed in `package.json` but are not used by the application source.

---

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) (the project's lockfile is `bun.lock`)
- A modern browser (current Chrome, Edge, Firefox, or Safari)

### Installation

```bash
git clone https://github.com/frostii-dev/KusumaraSkinStudio.git
cd KusumaraSkinStudio
bun install
```

### Development server

```bash
bun run dev
```

The dev server listens on port **3000** on all interfaces. Open the URL printed in the terminal, which includes the `/KusumaraSkinStudio/` base path:

```
http://localhost:3000/KusumaraSkinStudio/
```

### Production build

```bash
bun run build     # type-checks nothing; outputs to dist/
bun run preview   # serves the built dist/ locally
```

The build is a static site. `bun run deploy` publishes `dist/` with `gh-pages` (the project homepage is set for GitHub Pages).

### Other scripts

| Command | Purpose |
| --- | --- |
| `bun run lint` | Type-check the project with `tsc --noEmit` |
| `bunx tsx --test src/engine/*.test.ts` | Run the engine unit tests (167 tests) |
| `bun run clean` | Remove `dist/` |

### Optional environment variables

`.env.example` lists `GEMINI_API_KEY` and `APP_URL`. The application does not read them at present, so you can ignore them.

---

## Project Structure

```
.
├── index.html             App shell and favicon links
├── vite.config.ts         Vite config (base path /KusumaraSkinStudio/, dev server, aliases)
├── package.json           Scripts and dependencies
├── bun.lock               Bun lockfile
├── AGENT.md               Architecture and conventions for contributors and AI coding agents
├── public/
│   ├── capes/             60 official cape textures (64×32 PNG)
│   └── favicon*.png/.svg  Icons
└── src/
    ├── App.tsx            Workspace shell, autosave, keyboard shortcuts, modal wiring
    ├── main.tsx           React entry point
    ├── index.css          Tailwind theme tokens and global styles
    ├── components/        UI: toolbar, 2D texture editor, 3D viewport, layer panel,
    │                      dialogs, and the split-pane layout (WorkspaceSplitPane.tsx)
    │   └── ui/            Shared primitives (button, select, segmented control, tooltip, …)
    ├── engine/            Framework-free logic: painting, layer compositing, UV mapping,
    │                      3D rendering (SkinRenderer.ts), .kssp and PNG codecs,
    │                      capes, poses, history, and unit tests (*.test.ts)
    ├── stores/            Zustand stores (skin document, editor view state, context menus)
    ├── hooks/             Shared React hooks (keyboard shortcuts)
    ├── types/             Shared TypeScript types
    └── lib/               Small utilities (className helper)
```

---

## Usage Guide

### Interface

- **Top toolbar:** File menu (new, open, save, import, export, recent projects), undo and redo, the **Split / 3D / 2D** view switch, the **Layers** panel toggle, help, and **Export PNG**.
- **2D texture editor:** paint on the unwrapped skin. Use **Inner UV** / **Outer UV** / **Base Skin** to choose the target region, and zoom with the toolbar or the `+` / `-` keys.
- **3D viewport:** drag to orbit, use the pose and animation controls along the bottom, and paint directly on the model in Paint 3D mode.
- **Layers panel:** the stack lists layers top to bottom. Click a row to select it, double-click its name to rename it, and drag it to reorder. Drag a layer onto the trash icon to delete it.

### Keyboard shortcuts

These match the in-app **Help** dialog.

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + S` | Save `.kssp` project |
| `Ctrl/⌘ + Shift + S` | Export Minecraft PNG |
| `Ctrl/⌘ + O` | Import skin or layer |
| `Ctrl/⌘ + Z` / `Ctrl/⌘ + Y` | Undo / redo |
| `P` `B` `A` `E` | Pencil, brush, pixel-perfect, eraser |
| `O` `Q` `Y` | Outline, cluster, edge highlight |
| `U` `H` `J` `C` | Blend, shading, smudge, clone |
| `T` `N` `Shift + N` | Pattern stamp, noise, pixel scatter |
| `G` `K` `W` `Shift + W` `I` | Bucket, gradient, replace, palette remap, eyedropper |
| `[` / `]` | Decrease / increase brush size |
| `X` | Swap foreground and background colours |
| `S` | Toggle mirror symmetry |
| `M` `V` `F` | Select, move and transform, fill selection |
| `Ctrl/⌘ + T` | Transform selected pixels |
| `Ctrl/⌘ + C` / `X` / `V` | Copy, cut, paste selection |
| `Enter` / `Esc` | Apply / cancel transform (or deselect) |
| `Del` | Clear pixels inside the selection |
| `1` / `2` | Target inner / outer UV |
| `+` / `-` | Zoom the active pane |
| `Space` + drag | Pan the 2D canvas |

---

## Mobile Support

The layout adapts to three widths:

| Width | Behaviour |
| --- | --- |
| Under 768px (phone) | One pane at a time, with **3D Viewer** and **2D Texture** tabs along the bottom. Both panes stay loaded, so switching does not reset the 3D view. The Layers panel opens as an overlay and starts closed. |
| 768–1023px (tablet) | Panes stacked vertically with a horizontal divider. |
| 1024px and wider (desktop) | Panes side by side with a vertical divider. |

On phones the top toolbar scrolls sideways inside its own bar, and the page itself does not scroll sideways. Bottom tabs respect notches and home indicators. Double-tap zoom is disabled, while pinch-zoom remains available.

Some controls are still small for touch, and the top toolbar's right-hand controls need a sideways scroll on phones. See the "Known gaps" notes in [AGENT.md](./AGENT.md).

---

## Development

- Read [AGENT.md](./AGENT.md) before making architectural changes. It documents the layer model, compositing pipeline, `.kssp` format, history system, UI conventions, and the split-pane layout.
- Keep pure logic in `src/engine/` and free of React, so it can be tested with `bunx tsx --test`.
- Add or update unit tests alongside engine changes, and run `bun run lint` and the test command before opening a pull request.
- Follow the existing conventions: square corners (`rounded-none`), the graphite and lime palette, and the shared `<Tooltip>` system rather than native `title` attributes.

---

## License

Kusumara Skin Studio is released under the [MIT License](./LICENSE).
