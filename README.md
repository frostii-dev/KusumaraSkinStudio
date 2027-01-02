# Kusumara Skin Studio

Kusumara Skin Studio is a browser-based editor for Minecraft Java Edition skins. It works on 64×64 and legacy 64×32 skins, with a 2D UV texture editor and a live 3D character preview side by side.

The app runs entirely in the browser. There is no backend server.

## Features

- 2D UV texture editor with pixel grid and UV region outlines
- Live 3D character preview (Classic and Slim models) with orbit, pan, and zoom
- Painting tools, including pencil, brush, eraser, bucket fill, gradient, clone, and eyedropper
- Selections with move, rotate, resize, flip, copy, cut, and paste
- Rectangular, freehand, elliptical, and magic wand selections (contiguous or all matching colors), with invert, grow, and shrink
- Separate a selection into a new layer
- Layers with blend modes, opacity, visibility, locking, and reordering
- Adjustment layers (Recolor, RGB Curves, Hue & Saturation) and layer masks
- Undo and redo
- Import a skin from a PNG file, a Minecraft username, or a direct image URL
- Export a Minecraft PNG
- Save and open `.kssp` project files, with autosave and session recovery
- A gallery of 60 official Minecraft capes for preview, plus custom cape PNG import
- Idle, walk, and run animations in the 3D preview
- Responsive layout for phones, tablets, and desktops

## Requirements

- [Bun](https://bun.sh/). The project uses `bun.lock` as its lockfile.
- A modern web browser.

## Installation

Clone the repository and install the dependencies:

```bash
git clone https://github.com/frostii-dev/KusumaraSkinStudio.git
cd KusumaraSkinStudio
bun install
```

## Running the project

Start the development server:

```bash
bun run dev
```

The server listens on port 3000. The app is served under the `/KusumaraSkinStudio/` base path, so open:

```
http://localhost:3000/KusumaraSkinStudio/
```

## Building the project

Create a production build in `dist/`:

```bash
bun run build
```

To preview the production build locally:

```bash
bun run preview
```

Other scripts:

- `bun run lint` runs the TypeScript compiler with `--noEmit`.
- `bun run clean` removes `dist/`.

To run the engine unit tests:

```bash
bunx tsx --test src/engine/*.test.ts
```

## Basic usage

- **Views:** use the Split, 3D, and 2D buttons in the top toolbar to choose which panes are shown. In Split view, drag the divider between the panes to resize them (each pane stays between 30% and 70%).
- **Painting:** choose a tool and paint on the 2D texture. Paint directly on the 3D model in Paint 3D mode.
- **Layers:** open the Layers panel from the toolbar to add, reorder, and edit layers.
- **Importing and exporting:** use the Import button (or Ctrl+O) to load a skin, and Export PNG (or Ctrl+Shift+S) to download one.
- **Projects:** save the project as a `.kssp` file with Ctrl+S. Open a project from the File menu. Undo and redo with Ctrl+Z and Ctrl+Y.

The app includes a Help dialog with a full list of keyboard shortcuts.

## Project structure

- `src/App.tsx`: the main app shell
- `src/components/`: UI components, including the 2D and 3D panes and the layer panel
- `src/engine/`: editing logic, rendering, file formats, and unit tests
- `src/stores/`: application state
- `src/hooks/`: shared React hooks
- `public/capes/`: bundled cape textures
- `vite.config.ts`: build and dev server configuration
- `package.json`: scripts and dependencies

## Development notes

- The app is built with React 19, TypeScript, Vite, Tailwind CSS, and Three.js.
- Keep editing and file-format logic in `src/engine/` and free of React, so it can be unit tested.
- Read [AGENT.md](./AGENT.md) before making architectural changes. It describes the layer model, the file formats, the history system, the UI conventions, and the split-pane layout.

## License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details.
