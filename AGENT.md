# AGENT.md - Kusumara Skin Studio Architecture & Skin Import System

## 1. Overview & Architecture

Kusumara Skin Studio is a client-side React 19 + TypeScript + Vite single-page application built with Tailwind CSS v4, Three.js, and Zustand. It provides a dual-pane creative environment for authoring 64×64 modern and 64×32 legacy Minecraft Java Edition skins.

---

## 2. Supported Skin Import Methods

The application features a comprehensive, browser-only skin-import modal supporting three distinct input workflows:
1. **Upload PNG**: Local file picker and drag-and-drop zone supporting `.png` files with full alpha transparency.
2. **Minecraft Username**: Multi-provider Java Edition lookup querying public third-party skin services.
3. **Skin URL**: Direct `http(s)://` PNG image URL retrieval with strict MIME type and magic-byte validation.

---

## 3. Third-Party API Providers & Architecture

Skin lookup by username uses a decoupled provider abstraction (`SkinProvider`) defined in `/src/engine/MojangSkinClient.ts`:

```typescript
export interface SkinProfile {
  username: string;
  uuid: string;
  skinUrl: string;
  metadataModel: SkinModelType;
  providerName: string;
}

export interface SkinProvider {
  name: string;
  getProfile(username: string, options?: RemoteImportOptions): Promise<SkinProfile>;
  getSkin(username: string, options?: RemoteImportOptions): Promise<Blob>;
}
```

### Primary Provider: Moonrise API
- **Documentation**: https://docs.moonrise.gg/tools/skins/api
- **Profile Endpoint**: `GET https://docs.moonrise.gg/api/public/player-skin?edition=java&player={username}`
- **Texture Endpoint**: `GET https://docs.moonrise.gg/api/public/player-skin/texture?edition=java&player={username}`
- **Responsibilities**: Retrieves player UUID, canonical username, skin URL, and Classic/Slim model metadata.

### Secondary Provider: MC-Heads (Fallback)
- **Documentation**: https://mc-heads.net/
- **Skin Endpoint**: `https://mc-heads.net/skin/{username}`
- **Responsibilities**: Acts as an optional fallback when Moonrise API is unavailable or rate-limited. Validates blob size (> 1000 bytes) to reject default Steve/Alex fallback placeholders.

---

## 4. Username-to-Profile-to-Texture Flow

1. User enters a Java Edition username (validated via `/^[A-Za-z0-9_]{3,16}$/`).
2. Coordinator attempts retrieval from **Moonrise API**.
3. If Moonrise fails or returns an error, the system transparently falls back to **MC-Heads**.
4. The retrieved skin PNG is validated and decoded into a confirmation preview.

---

## 5. Texture Validation & Integrity Rules

- **Dimensions**: Strictly enforces `64×64` (Modern) or `64×32` (Legacy) PNG dimensions. Rejects invalid dimensions (e.g. `128×128`), corrupted PNGs, and non-PNG raster formats (JPEG, GIF, WebP, BMP, HTML, JSON, SVG).
- **Transparency**: Preserves exact RGBA pixel values and alpha channels without smoothing, compression, or stretching.
- **Model Detection**: Inspects Mojang/Moonrise profile metadata first (`'metadata'`), or uses arm-column heuristics (`'heuristic'`), falling back to manual model selection (`'ambiguous'`) if uncertain.

---

## 6. Error Handling & Deployment Considerations

- **Frontend-Only**: Requires no backend server or API keys.
- **CORS Handling**: Respects browser CORS policies without opaque workarounds, surfacing clear user-facing errors.
- **Timeouts & Cancellation**: Employs `AbortController` and 12-second timeouts with instant cancellation buttons.
- **Unsaved Changes**: Warns users if importing a skin will overwrite unsaved canvas edits.

---

## 7. Testing & Verification

- Unit tests run via Node's test runner: `npx --yes tsx --test src/engine/*.test.ts`.
- Browser verification utilizes Headless Chromium via Playwright CLI (`playwright-cli`).

---

## 8. Branding & Visual Identity Assets

### Product Identity
- **Application Name**: `Kusumara Skin Studio`
- **Short Name**: `Kusumara`
- **Product Category**: Minecraft Skin Editor
- **Visual Direction**: Minimal dark graphite creative workspace (`#121417` canvas, `#16191e` chrome, `#2b303a` hairlines) accented with vivid lime green (`#84cc16`, `#a3e635`, `#bef264`).
- **Emblem Concept**: Original geometric voxel **K** monogram with a detached floating upper-right pixel block referencing both Minecraft block geometry and outer-layer skin editing.

### Logo & UI Branding Locations
| Asset / Component | Path | Purpose |
| --- | --- | --- |
| Master SVG Logo | `/src/assets/kusumara-logo.svg` | Full-detail scalable brand emblem with layered lime/graphite gradients |
| Reusable React Logo | `/src/components/BrandLogo.tsx` | Inline SVG mark + wordmark (`mark`, `compact`, `full`, and `responsive` variants) using `useId()` to prevent gradient ID collisions |
| About Modal | `/src/components/AboutDialog.tsx` | Product information modal opened by clicking the brand button in the toolbar |
| Branded Error Fallback | `/src/components/ErrorBoundary.tsx` | Graceful crash screen wrapped around `<App />` in `/src/main.tsx` |
| Initial Loading Shell | `/index.html` (`#root`) | Inline dark graphite loading state shown before React hydrates |
| Package Metadata | `/package.json` | `"name": "kusumara-skin-studio"`, `"homepage": "https://frostii-dev.github.io/KusumaraSkinStudio/"` |
| Default Export Name | `/src/engine/SkinExporter.ts`, `/src/components/ExportDialog.tsx` | Fallback filename `'kusumara-skin'` when input is blank |

> **Note on Internal Identifiers**: Existing `localStorage` keys (`mc-skin-studio-palette-v1`, `mc-skin-studio-brush-presets-v1`) are intentionally kept unchanged to preserve saved user palettes and brush presets.

### Favicon & App Icon Assets
All favicon files live in `/public/` so Vite copies them verbatim to the root of `dist/`:

| File | Dimensions | Format | Notes |
| --- | --- | --- | --- |
| `/public/favicon.svg` | Scalable (`64×64` viewBox) | SVG | High-contrast simplified mark for crisp scaling in modern browser tabs |
| `/public/favicon.ico` | `16×16`, `32×32`, `48×48` | Multi-res ICO (embedded 32-bit PNG frames) | Authentic Windows/legacy browser icon container (not a renamed PNG) |
| `/public/favicon-16x16.png` | `16×16` | RGBA PNG | Browser tab raster icon with transparent rounded corners |
| `/public/favicon-32x32.png` | `32×32` | RGBA PNG | High-DPI tab and bookmark raster icon |
| `/public/apple-touch-icon.png` | `180×180` | RGBA PNG | Full-bleed `#16191e` background for iOS home screen icons |

### Favicon & Vite Base-Path Configuration
Because `vite.config.ts` sets `base: "/KusumaraSkinStudio/"` for GitHub Pages deployment, all icon links and the loading shell image in `/index.html` use relative `./` paths (using `%BASE_URL%` caused Vite's dev server to double-prefix the path as `/KusumaraSkinStudio/KusumaraSkinStudio/...`):

```html
<link rel="icon" href="./favicon.ico" sizes="48x48" />
<link rel="icon" type="image/svg+xml" href="./favicon.svg" />
<link rel="icon" type="image/png" sizes="32x32" href="./favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="./favicon-16x16.png" />
<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png" />
```

Both Vite dev (`http://localhost:3000/KusumaraSkinStudio/`) and production builds deployed to `https://frostii-dev.github.io/KusumaraSkinStudio/` resolve these paths directly to the real icon assets at the root of `dist/`.

### Updating or Replacing Branding Assets
1. Update the vector artwork in `/src/assets/kusumara-logo.svg` (full emblem) and `/public/favicon.svg` (simplified high-contrast mark).
2. Mirror the updated SVG paths inside `/src/components/BrandLogo.tsx`.
3. Re-rasterize `/public/favicon.svg` to `16×16`, `32×32`, and `48×48` RGBA PNGs (transparent corners) and `/src/assets/kusumara-logo.svg` (without rounded badge frame) to `180×180` on a solid `#16191e` background for `/public/apple-touch-icon.png`.
4. Pack the `16×16`, `32×32`, and `48×48` PNG buffers into a valid multi-resolution `/public/favicon.ico` binary.
5. Run `npm run build` and verify that all icon files exist in `dist/` and resolve with their real image MIME types.

---

## Photoshop-Style Layer System

Kusumara Skin Studio includes a non-destructive, real-pixel multi-layer stack shared across both the 2D Texture Editor and 3D Character Preview.

### 1. Layer Stack Architecture & Data Model
- **Types (`src/types/skin.ts`)**:
  - `SkinLayer`: `{ id, name, visible, opacity (0–1), blendMode, locked, isBase? }`
  - `LayerBlendMode`: `'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'additive'`
  - `ImportSkinMode`: `'replace-base' | 'new-layer' | 'replace-layer' | 'replace-project'`
- **Default project structure**: New projects start with a single `Base Skin` layer (`id: 'layer-base'`, `isBase: true`, `isModified: false`). Base Skin identity is determined strictly by metadata (`isBase === true`), never by layer name. The Base Skin can be renamed, edited, replaced, or deleted (only the final remaining layer in a stack is protected from deletion), and projects with no Base Skin remain fully editable and exportable.
- **Independent pixel buffers (`src/stores/skinStore.ts`)**: Each layer owns its own full-sheet `Uint8ClampedArray` (`64×64` or `64×32` RGBA) stored in `layerBuffers: Map<string, Uint8ClampedArray>` outside React state for 60fps painting.
- **Layer ordering**: Stored bottom-to-top in `useSkinStore.layers` (`layers[0]` is bottommost; last index is topmost). The docked Layer Panel displays layers top-to-bottom like Photoshop.

### 2. UV Region Targeting vs. Photoshop Layers
- **`selectedLayerId: string`** selects which Photoshop layer receives edits across all 2D and 3D painting, erasing, bucket fill, gradient, selection-move, clone, shading, blending, dithering, texture, and noise tools.
- **`activeUvRegion: 'base' | 'outer'`** remains a lightweight UV coordinate target for 2D UV outlines/highlights and 3D Inner/Outer mesh raycasting. Painting on an outer hat box in 3D writes directly to the outer UV coordinates of the currently selected Photoshop layer.

### 3. True Pixel Compositing & Caching (`src/engine/layerCompositor.ts`)
- All 7 blend modes compute exact straight-alpha W3C Compositing & Blending Level 1 pixel math (not CSS approximations): `Normal`, `Multiply`, `Screen`, `Overlay`, `Darken`, `Lighten`, and `Additive`.
- `LayerCompositeCache` lazily caches:
  1. The full composited `Uint8ClampedArray` used by the 2D Texture Editor (`getCompositeBuffer()`).
  2. The split `{ base, outer }` RGBA pair derived from that single composite via `splitImportedSkinPixels` used by `SkinRenderer.updateSkinBuffers` (`getSplitCompositeBuffers()`).
- Cache invalidation is driven purely by `(textureVersion, format, model, isolatedLayerId)`, avoiding redundant allocations during idle frames or camera orbits.

### 4. Editing Modes & Protection
- **Selected Layer Mode**: Displays the full composited layer stack while restricting mutations strictly to `selectedLayerId`.
- **Isolated Layer Mode (`isolatedLayerId`)**: Temporarily displays only the selected layer verbatim in both 2D and 3D (without mutating any stored `visible` flags). Exiting isolation restores exact prior visibility.
- **Edit Guards (`checkSelectedLayerEditable`)**: Locked layers or hidden layers (outside isolation mode) block painting, bucket fill, shape, gradient, move, clear, and replace actions with a descriptive toast message.

### 5. Layer Panel UI (`src/components/LayerPanel.tsx`)
- Docked on the right side of the workspace and toggleable from the top toolbar (`Layers` button).
- Includes: Create Empty Layer, Import Skin as Layer, Isolated Mode toggle, Blend Mode selector, Opacity slider (0–100%), HTML5 Drag-and-Drop reordering, Visibility Eye toggles, live `32×32` checkerboard pixel thumbnails, inline double-click rename, Lock/Unlock toggle, Duplicate, Merge Down, Merge Visible, Flatten Image (with confirmation dialogs for destructive merge/flatten actions), Clear Active Layer, and Delete.

### 6. Import Skin Destinations & Base Skin Management (`src/components/ImportSkinDialog.tsx`, `src/engine/baseLayer.ts`)
All import sources (Local PNG, Minecraft Username via Moonrise/MC-Heads, Direct URL) share the same validation pipeline and offer four explicit destinations:
1. **Replace Base Skin / Import as Base Skin** *(default)*: Replaces the designated `isBase === true` layer's pixel buffer while preserving its ID, stack position, and unrelated overlay layers. If `baseLayer.isModified` is true, an explicit warning prompts the user to choose **Replace Base Skin**, **Import as New Layer**, or **Cancel**. If the project has no Base Skin, inserts a new designated Base Skin layer.
2. **New Layer**: Inserts the validated RGBA texture directly above the selected layer, preserves alpha, auto-selects it, and auto-upgrades `64×32` legacy imports when added to a `64×64` project (or upgrades the project to `64×64` when importing a `64×64` sheet into a `64×32` project so no pixels are clipped).
3. **Replace Selected Layer**: Replaces only the currently selected unlocked layer using a sparse pixel diff so Undo restores the prior pixels.
4. **Replace Project**: Resets the project to a single `Base Skin` layer with an unsaved-changes warning when edits exist.
- **Base-less projects**: Deleting the Base Skin does not auto-recreate it. Unpainted areas composite transparently, all tools and exports remain valid, and users can add a fresh Base Skin anytime via **Add Base Skin** in the Layer Panel stack actions menu or by importing as Base Skin.

### 7. Native `.kssp` Project Format, Legacy Migration & PNG Export
- **`.kssp` Archive Structure (`src/engine/projectFormat.ts`, `src/engine/pngCodec.ts`)**: Official native project files use the `.kssp` extension (ZIP archive via `fflate`, `format: "kusumara-skin-studio-project"`, `schemaVersion: 2`):
  - `manifest.json` — project metadata (`skinName`, `model`, `skinFormat`, `baseLayerId` or `null`, `selectedLayerId`, `activeUvRegion`, `preview`, `editorSettings`, and ordered `layers[]` with `id`, `name`, `visible`, `opacity`, `blendMode`, `locked`, `isBase`, `isModified`, and `file`).
  - `layers/layer_001.png ...` — lossless straight 8-bit RGBA PNG per layer encoded/decoded with pure-TS `pngCodec.ts` (zero DOM dependency).
  - `previews/thumbnail.png` — flattened composite preview PNG.
- **Strict Validation & Safety**: Rejects path traversal (`..`, leading `/`, backslashes, null bytes), zip-bomb entry counts and uncompressed sizes, malformed manifests, duplicate layer IDs, missing PNGs, invalid PNG signatures/CRCs, and mismatched dimensions.
- **Legacy `.kusumara` Migration**: `loadProjectFromBytes()` detects ZIP magic (`PK\x03\x04`) vs UTF-8 JSON so legacy `.kusumara` v1 files still open cleanly, marking `migratedFromLegacy: true` and keeping `hasUnsavedChanges: true` until re-saved as `.kssp`.
- **Workflows & Shortcuts**: `Ctrl+S` saves the `.kssp` project; **Save Project As…** chooses a custom `.kssp` filename; **Open Project** accepts `.kssp` and legacy `.kusumara`; **New Project** and **Open Project** show an **Unsaved Changes** confirmation dialog (`Cancel`, `Discard Changes`, `Save .kssp`) when edits exist. `Ctrl+Shift+S` opens the Export Minecraft PNG dialog; `Ctrl+O` opens Import Skin; `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`) undo/redo across both painting and layer stack operations.
- **Export Minecraft PNG (`src/engine/SkinExporter.ts`, `src/components/ExportDialog.tsx`)**: Flattens only visible layers (ignoring isolation preview) through `compositeLayerStack` so exported PNG pixels match the exact blend-mode and opacity composite.

### 8. Screen-Space 1 CSS Pixel UV Overlay (`src/engine/uvOverlay.ts`, `src/components/TextureEditor.tsx`)
- A dedicated HiDPI overlay `<canvas>` (`data-testid="skin-2d-uv-overlay"`) sits directly over `skin-2d-canvas` and listens to live `devicePixelRatio` changes (`matchMedia` + `resize`).
- `buildDeduplicatedUVBoundarySegments()` collapses shared seams into unique edge spans so adjacent UV faces never double-thicken, promoting the active body-part outline (`#a3e635`) on top.
- `projectUVSegmentToScreenBar()` draws every UV boundary at exact `Math.max(1, Math.round(dpr))` backing-store pixels (**1 CSS pixel** at every zoom level `1x–20x`, viewport resolution, and DPR including `1.25`/`1.5`/`2`), clamped inside canvas bounds so outer edges stay visible. Pixel grid, region labels, gradient guide, lasso, selection marquee, clone crosshair, and hover brush preview render cleanly on the overlay.

### 9. Comprehensive Undo/Redo (`src/engine/HistoryManager.ts`)
Uses discriminated command entries to avoid cloning full stacks on every brush stroke:
- `pixels` — sparse `PixelChange[]` diff for painting, erasing, fill, gradient, move, and clear operations (also tracks `prevIsModified`/`nextIsModified`).
- `layer-add` / `layer-delete` — stores index, metadata (including `isBase` and `isModified`), and pixel snapshot so deleting any layer (including Base Skin) can be fully restored with Undo.
- `layer-meta` — lightweight before/after diffs for rename, visibility, lock, blend mode, and coalesced opacity slider drags.
- `layer-reorder` — before/after layer ID order array.
- `layer-replace` — sparse pixel diff + optional name/`isModified` diff for Replace Layer and Replace Base Skin imports.
- `layer-stack` — before/after snapshots for Merge Down, Merge Visible, and Flatten Image.

### 10. Key Files & Tests
- `src/engine/layerCompositor.ts` — blend math, compositing, pixel diffing, merge helpers, lazy cache.
- `src/engine/pngCodec.ts` — pure-TS lossless 8-bit RGBA PNG encoder/decoder with CRC validation.
- `src/engine/projectFormat.ts` — `.kssp` ZIP serializer/validator, `.kusumara` migration helper, and download trigger.
- `src/engine/baseLayer.ts` — metadata-only Base Skin helpers (`findBaseLayer`, `normalizeSingleBaseLayer`, `createBaseLayerMeta`).
- `src/engine/uvOverlay.ts` — deduplicated edge builder and exact 1 CSS px screen-space projection math.
- `src/engine/HistoryManager.ts` — structured command undo/redo stack with metadata coalescing.
- `src/stores/skinStore.ts` — multi-layer store, `layerBuffers`, `compositeCache`, and actions.
- `src/components/LayerPanel.tsx` — Photoshop-style docked Layer Panel UI.
- `src/engine/layerSystem.test.ts` — unit tests covering all 7 blend modes, alpha/transparency, isolation, merging, caching, history coalescing, and `.kssp` round-trip.
- `src/engine/ksspAndUv.test.ts` — unit tests covering `pngCodec`, `.kssp` ZIP structure/validation/editorSettings/base-less round-trip, `.kusumara` migration, exact 1 CSS px UV boundaries across zooms & DPRs, and metadata-only Base Skin identity.

---

## UI Refinement: Top Toolbar, Tooltip Reliability, and Layer Management

This section documents the top toolbar redesign, deterministic tooltip controller, and pointer-driven layer drag-and-drop & trash bin workflow.

### 1. Top Toolbar Architecture (`src/components/Toolbar.tsx`)
The main header removes horizontal scrolling (`overflow-x-auto`) so menus and tooltips never clip and organizes controls into clear creative-app groups:
- **Application & Document**: Kusumara Skin Studio mark, editable/visible current project name, and a lime-green unsaved-change indicator dot.
- **File Menu & Responsive Quick Actions**: A `File` popover menu provides the complete command set at every width (`New Project…`, `Open Project (.kssp)…`, `Save Project (.kssp)`, `Save Project As…`, `Import Skin / Layer`, `Export Minecraft PNG`). Quick-access `Save` (`md:inline-flex`) and `Import` (`lg:inline-flex`) buttons collapse gracefully on narrower desktop widths without overlapping or hiding features.
- **Editing Actions**: `Undo` (dynamically reflecting the last history action label), `Redo`, and a contextual `Clear Selection` control shown only when a selection is active.
- **Workspace Controls**: View mode segmented toggle (`Split` / `3D` / `2D`) and `Layers` panel visibility toggle.
- **Utilities & Primary CTA**: Help/About menu opening `HelpDialog` (keyboard shortcuts & workflow guide) and `AboutDialog`, paired with a single vivid lime-green `Export PNG` primary button.

### 2. Deterministic Tooltip Architecture (`src/engine/tooltipController.ts`, `src/components/ui/tooltip.tsx`)
To prevent stale, adjacent, mis-targeted, or competing browser-generated tooltips:
- **Singleton Ownership State Machine**: `tooltipController.ts` guarantees at most one `activeId` or `pendingId` owner at a time. Entering a new control immediately closes any open tooltip, cancels any prior pending delay timer, and rejects stale timer callbacks whose ID no longer matches `pendingId`.
- **Single Global Provider**: Mount `<TooltipProvider delayDuration={350}>` once at the application root (`src/App.tsx`). Never add nested or competing tooltip providers.
- **No Native HTML `title` Tooltips**: Do **not** add `title` attributes to buttons, icons, swatches, badges, popovers, or third-party components to display tooltips (and do not try to suppress them with CSS). Always use `<Tooltip>`, `<TooltipTrigger asChild>`, `<TooltipContent>`, and `<TooltipLabel label shortcut description />`.
- **Popover + Tooltip Composition**: When a control triggers both a popover and a tooltip, nest `<Tooltip open={open ? false : undefined}><PopoverTrigger asChild><TooltipTrigger asChild><button ... /></TooltipTrigger></PopoverTrigger><TooltipContent>...</TooltipContent></Tooltip>` so tooltips suppress cleanly while the popover is open and never conflict on click or focus.
- **Disabled Controls & Accessibility**: Keep `aria-label`, `aria-pressed`, `aria-expanded`, and `aria-describedby` intact when removing native `title` attributes. When a disabled button should still explain why it is unavailable on hover or keyboard focus (e.g., `Undo`, `Redo`, `Merge Down`, `Delete`), wrap it inside `<span className="inline-flex" tabIndex={disabled ? 0 : undefined}>` as the direct child of `<TooltipTrigger asChild>` (avoiding double Tab stops when enabled).
- **Pointer-Safe Positioning & Cleanup**: `TooltipProvider` uses `delayDuration={350}`, `skipDelayDuration={0}`, and `disableHoverableContent`. `TooltipContent` renders with `pointer-events-none`, `collisionPadding={8}`, `sticky="always"`, and `updatePositionStrategy="always"`. Active/pending tooltips dismiss immediately on `scroll`, `resize`, `blur`, `pointerdown`, and `Escape`, and unmounting triggers clear ownership cleanly.
- **Consistent Formatting**: `<TooltipLabel label shortcut description />` standardizes tooltips across the top toolbar, 2D texture pane, 3D viewport, popovers (pose selector, parts visibility, view settings, color picker, brush settings), and layer panel.

### 3. Pointer-Driven Layer Drag Reordering (`src/engine/layerDrag.ts`, `src/components/LayerPanel.tsx`)
HTML5 drag-and-drop is replaced with Pointer Events (`5px` movement threshold):
- **Insertion Indicator & Ghost**: Pure geometry helper `computeLayerDropTarget()` maps pointer Y coordinates against visible row rects ordered top-to-bottom, rendering a crisp horizontal lime indicator line (`data-testid="layer-drop-indicator"`) above, between, or below valid targets while ignoring no-op slots. A floating drag ghost tracks the pointer and disables accidental text selection (`userSelect: 'none'`).
- **Click & Canvas Protection**: Child buttons/inputs inside layer rows ignore drag initiation; `suppressClickRef` prevents accidental layer selection on release after dragging. Pressing `Escape` cancels the drag cleanly without mutating the stack.
- **Edge Auto-Scrolling**: When dragging near the top or bottom `38px` edge of the scrollable layer list, `computeAutoScrollSpeed()` drives a smooth `requestAnimationFrame` scroll loop proportional to edge proximity.
- **Data Integrity**: Reordering swaps only the layer order array in the store, preserving every layer's ID, pixel buffer, opacity, blend mode, visibility, and lock state.

### 4. Photoshop-Style Drag-to-Delete Trash Bin (`src/components/LayerPanel.tsx`)
- **Dedicated Drop Target**: The bottom-right trash bin button (`data-testid="layer-delete-btn"`) works both as a click-to-delete action for the active layer and as a drop target during drag operations, hit-tested via `isPointerInBounds()` with a `6px` hit-box padding.
- **Visual Feedback & Protection**: `canDeleteLayer()` protects only the final remaining layer — Base Skin can be deleted via both click and drag-to-trash. Hovering a deletable layer highlights the bin red (`Drop to delete`), while hovering the last remaining layer highlights amber/blocked (`Last layer`) and refuses deletion on drop with a toast notification.
- **Undo/Redo Safety**: Deletion occurs strictly on a valid `pointerup` inside the trash bin bounds; dragging away cancels deletion. Every deletion records a `layer-delete` history entry so `Ctrl+Z` restores the layer with its exact index, metadata, and pixel data.

### 5. Key Refinement Tests
- `src/engine/uiRefinement.test.ts` — unit tests covering the tooltip ownership state machine (rapid switches, stale timers, leave/focus/blur/dismiss) and layer drag geometry (top/middle/bottom insertion, no-op slots, edge auto-scroll, trash hit-testing, and protection rules).
