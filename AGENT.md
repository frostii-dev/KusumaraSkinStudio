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
At `lg` and wider the main header has no horizontal scrolling, so menus and tooltips never clip. Below `lg` it scrolls sideways inside its own bar (see **Responsive Workspace Layout** below). Controls are organized into clear creative-app groups:
- **Application & Document**: Kusumara Skin Studio mark, editable/visible current project name, and a lime-green unsaved-change indicator dot.
- **File Menu & Responsive Quick Actions**: A `File` popover menu provides the complete command set at every width (`New Project…`, `Open Project (.kssp)…`, `Save Project (.kssp)`, `Save Project As…`, `Import Skin / Layer`, `Export Minecraft PNG`). Quick-access `Save` (`md:inline-flex`) and `Import` (`lg:inline-flex`) buttons collapse gracefully on narrower desktop widths without overlapping or hiding features.
- **Editing Actions**: `Undo` (dynamically reflecting the last history action label), `Redo`, and a contextual `Clear Selection` control shown only when a selection is active.
- **Workspace Controls**: View mode segmented toggle (`Split` / `3D` / `2D`) and `Layers` panel visibility toggle.
- **Utilities & Primary CTA**: two independent square icon buttons, `Keyboard Shortcuts` (`Keyboard` icon, opens `HelpDialog`, `data-testid="toolbar-shortcuts-btn"`) and `About Me` (`Info` icon, opens `AboutDialog`, `data-testid="toolbar-about-btn"`), paired with a single vivid lime-green `Export PNG` primary button.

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

---

## Autosave, Per-Layer Color Adjustments, and 3D Animations

### 1. Browser Autosave, Session Recovery & Recent Projects (`src/engine/projectStorage.ts`, `src/components/RecentProjectsDialog.tsx`, `src/components/RecoveryDialog.tsx`)
- **Storage Architecture**: Uses **IndexedDB** (`kusumara-skin-studio-db`, stores `projects` and `session`) to store full lossless `.kssp` ZIP archive bytes alongside metadata (`name`, `model`, `skinFormat`, `layerCount`, `updatedAt`, `hasUnsavedChanges`, `byteSize`) and a crisp 64×64 pixel-art face thumbnail (`renderBufferThumbnailDataUrl`). Falls back gracefully to in-memory storage when IndexedDB is unavailable (such as Node unit tests or restricted private browsing), surfacing quota errors cleanly.
- **Autosave & Recovery Flow**:
  - Edits that set `hasUnsavedChanges = true` trigger a debounced autosave (`1200ms`) in `src/App.tsx`, updating both the `session` recovery snapshot and the `projects` list (keyed by stable `projectId`).
  - `visibilitychange` (when hidden) and `pagehide` trigger an immediate background flush so unsaved work survives refreshes and tab closes.
  - On startup, if an autosaved snapshot has `hasUnsavedChanges === true`, `RecoveryDialog` prompts the user to **Restore Session** or **Start Fresh** (discarding clears the autosave key).
  - Manual `.kssp` saves clear the dirty autosave recovery snapshot and update the saved entry inside Recent Projects.
- **Recent Projects List**: Accessible from **File → Recent Projects…** (`data-testid="toolbar-recent-projects-btn"`). Keeps up to **12** most recent projects (`MAX_RECENT_PROJECTS`), automatically pruning oldest entries via `selectProjectsToPrune()`. Supports **Open** (with unsaved-changes confirmation when dirty), **Download `.kssp`**, and **Delete**.

### 2. Per-Layer Hue, Saturation, Brightness & Contrast (`src/engine/colorAdjust.ts`, `src/components/ColorAdjustDialog.tsx`)
- **Pure Color Pipeline**: Straight-alpha RGB↔HSL rotation (`hue`: `-180°..+180°`), saturation scaling (`-100..+100`), brightness offset (`-100..+100`), and midpoint-centered contrast (`-100..+100`). Fully transparent pixels (`alpha === 0`) are left completely untouched.
- **Live Preview & Single-Step Undo**: Opening **Adjust Colors…** from the Layer Panel **Stack Actions** menu or a layer row's **More Actions** menu (guarded by `checkSelectedLayerEditable()`) captures a pristine buffer snapshot. Dragging sliders updates the live layer buffer and bumps `textureVersion` via `previewLayerBuffer()` so both 2D and 3D views update immediately without polluting history. **Cancel** (or closing the dialog) restores the exact original snapshot; **Apply** commits a single sparse `pixels` Undo/Redo entry via `commitLayerBufferDiff()` (updating `isModified` when applied to a Base Skin).

### 3. 3D Animation Cycles & Turntable (`src/engine/animations.ts`, `src/engine/SkinRenderer.ts`, `src/components/SkinViewport.tsx`, `src/components/PoseSelector.tsx`)
- **Deterministic Rig Solver**: `sampleAnimationRig(mode, timeSec)` supports `'none'` (static 14 pose presets unchanged), `'idle'`, `'walk'`, and `'run'` using the exact `'YXZ'` Euler degree convention of `SkinRenderer` (opposite arm/leg swing and stride `bodyBobY` for walk/run; waist, neck, and shoulder rotations for idle).
- **Grounded Idle Animation Constraint**:
  - During `'idle'`, `sampleAnimationRig` outputs `bodyBobY: 0` strictly and keeps both legs unrotated (`{ rx: 0, ry: 0, rz: 0 }`) so feet remain flush at `y = 0` for both Classic and Slim models.
  - `SkinRenderer` locks `characterRoot.position.y = 0` (clearing any residual `animBlendFromRootY` or previous pose vertical offset on entry and bypassing root-Y interpolation during `'idle'`), keeping root elevation numerically invariant while head, upper torso, and arms animate smoothly through joint rotations alone.
- **Animation & Default Pose Compatibility**:
  - **Automatic Default Pose Switch**: Enabling an animation (`idle`, `walk`, or `run`) via `useEditorStore.setAnimationMode` transitions `viewport.pose` once to `DEFAULT_POSE_ID` (`'default'`) through `resolveAnimationModeTransition()`. The reset never runs per-frame inside render loops.
  - **Direct Static Pose Switching**: Selecting any static pose preset directly in `PoseSelector` (even while an animation is playing) calls `setPose(preset.id)`, which immediately stops animation (`animationMode = 'none'`), exits the animation render loop, and smoothly transitions the character to the chosen static pose without conflict. Subsequent pose selections update normally.
  - **Re-enabling & Loading**: Turning an animation cycle back on resumes playback cleanly from the current skeleton pose back into `Default` via `computeTransitionBlendAlpha`. Loading a `.kssp` file with a saved pose calls `setPose()`, cleanly exiting any active animation.
  - **Smooth Transitions**: Entering or switching animation cycles captures the current skeletal quaternions, arm offsets, and root elevation (with root Y locked to `0` for `'idle'`) and smoothly blends via C1 smoothstep (`computeTransitionBlendAlpha` over `ANIMATION_TRANSITION_DURATION_SEC = 0.22s`); returning to `'none'` smoothly slerps joints back to the target pose via `poseTransitionActive`.
  - **Preview-Only Scope**: Pose and animation synchronization affects solely the 3D preview (`editorStore` & `SkinRenderer`) and never touches skin pixel buffers, UV mapping, layer state, or PNG exports.
- **Independent Turntable & Paint Safety**: `turntable` smoothly rotates `characterRoot.rotation.y` at `TURNTABLE_RAD_PER_SEC` (`0.6 rad/s`), automatically suspends while actively painting in 3D (`setTurntableSuspended`), and resets cleanly to `0` when turned off.
- **On-Demand Static Rendering**: Continuous `requestAnimationFrame` ticking only runs while an animation cycle is playing or turntable spin is active; static poses and paused animation frames stay strictly on-demand.
- **Controls & Tooltips**: Exposed beside `PoseSelector` in the 3D dock (cycle selector popover with `Static`/`Idle`/`Walk`/`Run` + `0.5×`/`1×`/`1.5×`/`2×` speed, inline Play/Pause toggle when animating, and Turntable toggle). All controls strictly use the global custom `<Tooltip>` system with zero native `title` attributes.

### 4. Opaque Brush Cursor Previews & Bidirectional 2D ↔ 3D Hover Sync (`src/engine/hoverSync.ts`)
- **100% Opaque Hover Previews**: Hover cursor footprints in both the 2D `overlayCanvasRef` (`TextureEditor.tsx`) and 3D `cursorGroup` (`SkinRenderer.ts`) render at full opacity (`globalAlpha = 1`, `opacity = 1`, `toneMapped = false`) using solid normalized brush colors (`normalizeOpaqueHex`) and a high-contrast dual perimeter contour (`#0b0e14` + `#f8fafc`) so cursors remain crisp on light, dark, and matching-color skin pixels. Tool painting opacity (`brushOpacity`) continues to govern actual paint/fill commits without diluting hover previews.
- **Bidirectional UV Hover Synchronization**:
  - **2D → 3D (`resolve2dPixelTo3dTargets`)**: Hovering mapped pixels on the 2D canvas resolves `(part, layer, face, localX, localY)` via `SkinUV.ts` and highlights the matching 3D surface texel/footprint (`SkinRenderer.showHoverFromUvTargets`), respecting hidden parts/layers, Classic vs. Slim geometry, and `64×32` legacy mirroring while hiding on unmapped sheet areas or pointer leave.
  - **3D → 2D (`resolve3dHitTo2dPixel`)**: Hovering the 3D character raycasts the visible mesh (supporting both `Paint 3D` and idle `Orbit` character hover, plus `64×32` mirrored limb reverse-mapping) and highlights the exact pixel + face-clipped brush footprint on the 2D overlay canvas.
  - **Zero React Re-Renders on Pointer Move**: Pointer hover updates flow through an imperative pub/sub coordinator (`hoverSyncBus`), drawing solely onto `overlayCanvasRef`, updating the coordinate readout DOM ref (`data-testid="hover-coord-readout"`), and positioning `SkinRenderer`'s cursor group without triggering React re-renders or composite texture rebuilds.

### 5. Tests
- `src/engine/nextUpgrades.test.ts` — unit tests covering straight-alpha color adjustments, animation rig bounds & stride symmetry, pose-animation state synchronization & smooth transition curves, and IndexedDB storage helpers.
- `src/engine/hoverSync.test.ts` — unit tests covering opaque hex normalization, bidirectional 2D ↔ 3D UV coordinate resolution (Classic/Slim, Inner/Outer, `64×32` mirrored limbs, unmapped pixels), `hoverSyncBus` source-scoped clearing, and animation ↔ static pose switching round-trips.

---

## Unified Square-Corner & Custom Dropdown Design System

### 1. Square-Corner Tokens & Shared Primitives (`src/index.css`, `src/components/ui/*`)
- **Zero-Radius Geometry**: `--radius: 0px` and `--control-radius: 0px` enforce crisp `0px` (`rounded-none`) geometry across all buttons, icon buttons, inputs, dropdown triggers/menus, segmented tabs, checkboxes/switches, sliders, tooltips, dialogs, popovers, panels, layer rows, thumbnails, badges, scrollbars, and alert callouts while keeping Lucide and geometric SVG icons untouched.
- **Explicit Interactive States**: Controls never rely on color alone for state communication.
  - `src/components/ui/button.tsx` standardizes variants (`default`, `secondary`, `ghost`, `outline`, `destructive`, `tool`, `toolActive`, `chip`, `chipActive`) and heights (`xs`, `sm`, `default`, `lg`, `icon*`), marking selected tool/chip states with bordered lime surfaces plus a bottom inset indicator bar (`shadow-[inset_0_-2px_0_0_#84cc16]`) and `focus-visible` lime rings.
  - `src/components/ui/segmented.tsx` (`SegmentedGroup`, `SegmentedButton`) provides shared square-corner tab/segmented bars (`lime` and `neutral` tones) across toolbar view toggles, UV region selectors, 3D model toggles, and modal workflows.
  - `src/components/ui/input.tsx` (`Input`) standardizes `xs` (`24px`), `sm` (`28px`), and `default` (`32px`) text fields.
  - `src/index.css` defines `.studio-menu-item`, `.studio-menu-item-active`, `.studio-menu-item-accent`, `.studio-menu-item-destructive`, and `.studio-kbd` for unified popover menus and shortcut badges.

### 2. Unified Custom Dropdown System (`src/components/ui/select.tsx`)
- **No Native `<select>` Menus**: All visible browser-native `<select>` dropdowns across the workspace (Layer Blend Mode in `src/components/LayerPanel.tsx`, 2D Body Part UV highlight filter in `src/components/TextureEditor.tsx`, and Brush Preset selector in `src/components/BrushSettingsPanel.tsx`) are replaced with `@radix-ui/react-select` via `Select*` primitives and `<CustomSelect>`.
- **Behavior & Accessibility**: Supports click-to-open/close, keyboard arrow navigation, `Enter`/`Space` selection, `Escape` dismissal, outside-click closing, `aria-label` trigger labeling, viewport-aware collision positioning (`position="popper"`, `collisionPadding={8}`), and scrollable long option lists with scroll buttons.
- **Visual Consistency & Radix Empty-Value Guard**: Triggers and option items use `0px` corners, `#121417`/`#16191e` graphite surfaces, `#2b303a` borders, `#242931` highlighted hover rows, and `#1c2418` checked rows with left inset lime bars (`shadow-[inset_2px_0_0_0_#84cc16]`) and checkmarks. Because Radix `<Select.Item>` forbids `value=""`, unset states (such as custom brush preset mode when `activePresetId === null`) pass `value=""` to `<Select>` with `<SelectValue placeholder="…" />` without rendering an empty-string `<SelectItem>`.



---

## Specialized Minecraft Pixel-Art Brushes (`src/engine/skinDesignBrushes.ts`, `src/engine/advancedBrushes.ts`)

To cover distinct Minecraft skin detailing workflows without duplicating existing tools:

1. **Outline Brush (`outline`, Shortcut `O`)**:
   - Captures a stroke-initial pixel snapshot so continuous drags do not recursively outline newly placed outline pixels.
   - Supports **Inside**, **Outside**, and **Centered** placement (`1–3px` thickness, configurable alpha threshold, FG or custom outline color) using 8-connected Chebyshev distance for gap-free corners around both painted pixel shapes and active rectangular/freehand selections within UV face boundaries.
2. **Pattern Stamp Brush (upgraded `texture`, Shortcut `T`)**:
   - Extends the existing stamp tool rather than duplicating it, adding crisp pixel-art motifs (**Stripes**, **Checkerboard**, **Dots**, **Crosses**, **Diamond**, plus Bricks, Weave, Scales, Bark, and Custom), **Flip H / Flip V** transforms, rotation, scale (`1–3×`), spacing, and **Capture Selection** (`captureSelectionAsTextureStamp`) to stamp copied skin regions while preserving transparency.
3. **Cluster Brush (`cluster`, Shortcut `Q`)**:
   - Stamps cohesive pixel clusters (**Diagonal**, **Stepped**, **Diamond**, **Cross**, **Square**, or **5×5 Custom** matrix) with configurable size (`2–7px`), rotation/orientation, spacing, and live silhouette cursor previews.
4. **Edge Highlight Brush (`edgeHighlight`, Shortcut `Y`)**:
   - Inspects alpha borders and color-contrast edges within UV bounds to apply **Inner Edge** hue-preserving highlights or **Outer Rim** contours, filtered by edge normal direction (`All`, `Top-Left`, `Top`, `Top-Right`, `Left`, `Right`, `Bottom`) and sensitivity threshold.
5. **Pixel Scatter Brush (`scatter`, Shortcut `Shift+N`)**:
   - Emits deterministic seeded (`mulberry32`) spatial `1–3px` pixel specks/mini-clusters with configurable density, scatter spacing, randomness, and subtle HSV color variation without replacing `noise`'s in-place grain role.
6. **Palette Remap Brush (`paletteRemap`, Shortcut `Shift+W`)**:
   - Applies multiple enabled **Source → Target** color mapping rules simultaneously within tolerance while strictly preserving transparency (`alpha === 0`) and optionally transferring relative HSL lightness contrast (`paletteRemapPreserveLuminance`) across shaded ramps.

---

## Selection Transformation & Photoshop-Style Selection Boundary (`src/engine/selectionTransform.ts`, `src/engine/selectionWorkflow.ts`)

1. **Photoshop-Style Marching-Ants Boundary (`extractSelectionBoundarySegments`, `src/components/TextureEditor.tsx`)**:
   - Both rectangular selections and arbitrary pixel-mask selections (including lasso freehand and transformed patches) render crisp, pixel-aligned animated dashed boundaries via merged outer-perimeter edge segments (`#0b0e14` high-contrast solid base + `#ffffff` animated dashed marching ants at `110ms` intervals, automatically pausing under `prefers-reduced-motion: reduce)`).
   - Selection boundaries apply zero interior tint wash so underlying skin pixels stay unobstructed, remain clearly visible over transparent checkerboard areas and canvas edges across zoom levels `1x–20x` and varying DPRs.
2. **Real Pixel Content Transformation (`renderSelectionTransform`, `SelectionTransformGizmo.tsx`, `SelectionBar.tsx`)**:
   - **Move**: Dragging inside the selection box (with Move tool `V` or during active Transform `Ctrl+T`) lifts and repositions the selected pixel patch cleanly onto integer grid coordinates, clearing only the source region from `underlayBuffer` and updating both 2D and 3D views live.
   - **Rotate**: Dragging the external rotation handle (`rotate`, connected to top edge midpoint `n`) rotates selected pixel content smoothly (`Shift` snaps to `15°` increments); contextual `SelectionBar` provides `90°`, `180°`, and `270°` quick presets plus custom numerical angles (`-360°..360°`).
   - **Resize**: Eight square (`0px` radius) corner and edge handles (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`) pin the opposite anchor corner/edge in skin space (`Shift` locks aspect ratio on corners), accompanied by custom numeric `W`/`H` inputs.
   - **Flip**: Horizontal (`Flip H`) and vertical (`Flip V`) pixel flips mirror content cleanly inside the selection frame.
   - **Pixel-Art Fidelity & Bounds**: Uses pure nearest-neighbor resampling with exact integer grid alignment on cardinal `90°` multiples, strict straight-alpha preservation (never writing opaque black or punching holes from transparent selected pixels), and strict clipping at `64×64` / `64×32` boundaries without wrap-around.
3. **Commit, Cancel, Reset, Clipboard & Undo Safety**:
   - Live previews update the active layer buffer via `previewLayerBuffer()` without cluttering history; **Apply (`Enter`)** commits a single sparse `pixels` diff via `commitLayerBufferDiff()` (`Ctrl+Z`/`Ctrl+Y` undo/redo in one atomic step); **Cancel (`Esc`)** restores exact pre-transform layer pixels and selection; **Reset** restores initial geometry/pixels while staying in transform mode.
   - **Copy (`Ctrl+C`)**, **Cut (`Ctrl+X`)**, **Paste (`Ctrl+V`)**, and **Clear (`Del`/`Backspace`)** respect active-layer isolation and editable guards (`checkSelectedLayerEditable`).
4. **Tests**:
   - `src/engine/selectionTransform.test.ts` — unit tests covering cardinal integer exactness, nearest-neighbor scaling & custom-angle zero-blur, H/V flips, irregular masks, transparent-pixel boundary persistence, `64×32` boundary clipping, opposite-anchor resize, gizmo handle hit-testing, and Copy/Cut/Paste/Clear operations.

---

## Non-Destructive Adjustment Layers & Editable Masks (`src/engine/adjustmentCompositor.ts`, `src/engine/curves.ts`, `src/engine/hsvAdjust.ts`, `src/engine/recolor.ts`, `src/components/AdjustmentSettingsPanel.tsx`)

1. **Architecture & Non-Destructive Stack Evaluation**:
   - Adjustment layers (`type: 'adjustment'`) sit directly inside the unified ordered `layers` stack (`SkinLayer`) alongside standard raster paint layers and never mutate the Base Skin or underlying pixel buffers.
   - Supported adjustment engines:
     - **Recolor (`recolor`)**: Matches chromatic or near-achromatic/grayscale source hues within feathered tolerance and remaps to target hue/shift/saturation/lightness with optional luminance preservation.
     - **RGB Curves (`curves`)**: Evaluates overshoot-free Fritsch–Carlson monotonic cubic Hermite spline 256-entry LUTs (`buildCurvesLUT`) for master `RGB` plus independent `R`, `G`, and `B` channels, skipping identity curves for zero overhead.
     - **Hue & Saturation (`hsv`)**: Adjusts hue rotation, saturation, vibrance (boosts muted tones proportionally), lightness, strength, and optional single-tint Colorize mode.
   - `compositeLayerStack()` and `LayerCompositeCache` apply each visible adjustment layer in stack order to the composited buffer directly beneath it; isolating an adjustment layer previews it over the visible stack below so users can judge its effect clearly.
   - `ExportDialog.tsx` passes `layerMasks` to `compositeLayerStack()` so exported Minecraft PNGs match the rendered preview verbatim.

2. **Editable Grayscale RGBA Masks (`layerMasks`)**:
   - Each adjustment layer owns a full-sheet RGBA mask buffer (`64×64×4` or `64×32×4`) stored in `layerMasks` (`src/stores/skinStore.ts`).
   - `sampleMaskValue()` computes opacity from luminance × alpha (white = `255` reveal, black or erased `a = 0` = `0` hide, gray = proportional strength) and respects `maskInverted`.
   - Clicking an adjustment layer's `32×32` `MaskThumbnail` or the **Paint Mask** button activates `activeMaskLayerId`, routing existing 2D (`TextureEditor.tsx`) and 3D (`SkinViewport.tsx`) brush tools through `getActivePaintTarget()` with a clear **Editing Mask** banner and **Exit** action.
   - **View Mask** toggles a grayscale overlay preview (`buildMaskVisualizationBuffer`) on the 2D canvas without altering compositing or exports.

3. **Undo/Redo & `.kssp` Persistence**:
   - `HistoryManager` preserves `isMask?: boolean` and `prevIsModified`/`nextIsModified` on sparse `pixels` entries, stores `maskBuffer` snapshots on `layer-add`, `layer-delete`, and `layer-stack`, and coalesces slider/curve/color drags via `pushMetaCoalesced()`.
   - `projectFormat.ts` serializes adjustment metadata (including `recolor.selective`, `maskEnabled`, `maskVisible`, and `maskInverted`) in `manifest.json` (skipping raster PNG creation for adjustment layers) and saves editable masks as lossless `masks/mask_NNN.png` files inside `.kssp` archives. Loading older `.kssp` archives without `maskFile` safely falls back to a full-white revealed mask and `maskEnabled: true`.

4. **Adjustment Layer Visual Conventions & Controls (`LayerPanel.tsx`, `AdjustmentSettingsPanel.tsx`)**:
   - Adjustment rows are visually distinguished from neutral pixel layers by a subtle tinted graphite-olive background, left accent border, and typed `32×32` `0px` adjustment icon thumbnails (**Recolor** `Palette` lime, **RGB Curves** `TrendingUp` sky, **Hue & Saturation** `SunMedium` amber) linked by a `1px` connector bar to a separate `32×32` `MaskThumbnail`.
   - Clicking the **adjustment thumbnail** selects the layer and exits mask editing (`exitMaskEditing`) to open/focus adjustment parameters; clicking the **mask thumbnail** enters/toggles mask-editing mode (`toggleMaskEditing`). Active rings and row subtitles clearly indicate `Adjustment` vs `Editing Mask`, while disabled masks (`maskEnabled === false`) render a red cross overlay and bypass mask filtering without discarding painted mask data.
   - `AdjustmentSettingsPanel.tsx` docks cleanly inside `LayerPanel.tsx` with an `Adjustment` / `Mask` mode switcher, `<CustomSelect>` type selector, `Enable/Disable Mask` button, and **Affinity Photo-style Recolor** controls (`Target Color`, optional `Limit to Source` selective range with `Source Color` + `Tolerance`, `Hue Shift`, `Saturation`, `Lightness`, `Strength`, and `Preserve Luminosity`).
   - Recolor precomputes target/source HSL state once per buffer pass (`prepareRecolorContext`) and uses 9-step monotonic bisection to match each pixel's **Rec. 709 perceptual relative luminance** (`0.2126 R + 0.7152 G + 0.0722 B`) when `preserveLuminance` is enabled, keeping dark blue→red shadows, midtones, and highlights faithfully shaded rather than flattening to a solid tint. HSV similarly precomputes colorize HSL once per pass (`prepareHsvContext`).

5. **Color-Picker State & Performance Architecture (`src/engine/colorPreviewBus.ts`, `src/components/ColorPicker.tsx`, `src/components/PaneColorPickerButton.tsx`)**:
   - **Zero-React-rerender transient preview**: While dragging the SV gradient box or Hue slider, `ColorPicker.tsx` caches the SV bounding rect on `pointerdown`, coalesces pointer updates with `requestAnimationFrame`, updates its own swatch/thumb/readout/inputs imperatively via refs, and broadcasts transient hex values on `colorPreviewBus`. The final color is committed **once** to `useToolStore` (`setPrimaryColor(hex, true)`) on pointer release/blur without flooding `recentColors`.
   - **Isolated subscriptions**: `PaneColorPickerButton.tsx` reflects live `colorPreviewBus` previews via direct DOM refs; `RecentColorsGrid` and `CustomPaletteGrid` are memoized with `React.memo`; `TextureEditor.tsx`, `SkinViewport.tsx`, and `BrushSettingsPanel.tsx` no longer subscribe to `primaryColor`/`secondaryColor` in React.
   - **No wasted canvas/WebGL work**: `TextureEditor.tsx` excludes color changes from `drawBaseCanvas()` (eliminating full composite/checkerboard redraws during color selection) and reuses a persistent `scratchImageDataRef` instead of allocating new `ImageData`/`Uint8ClampedArray` buffers on redraw. Both `TextureEditor.tsx` and `SkinViewport.tsx` listen imperatively to `colorPreviewBus` and `useToolStore.subscribe` solely to refresh the active hover cursor overlay when hovering.
   - **Thumbnail & ColorRow caching**: `LayerPanel.tsx` reuses shared scratch offscreen canvases/`ImageData` for `32×32` layer and mask thumbnails, and `AdjustmentSettingsPanel.tsx` rAF-throttles native `<input type="color">` swatches so dragging adjustment colors stays responsive.

6. **Tests**:
   - `src/engine/adjustmentLayers.test.ts` — covers monotonic cubic Hermite curves, HSV/vibrance/colorize, Affinity-style perceptual luminance-preserving recolor (dark blue→red shading preservation & full-mask mode), stride-4 RGBA mask sampling, inversion, `maskEnabled` bypass, non-destructive compositing & isolation, `.kssp` mask/`selective`/`maskEnabled` round-tripping, and `colorPreviewBus` semantics.

---

## Universal Layer Mask Support (`src/engine/adjustmentCompositor.ts`, `src/engine/layerCompositor.ts`, `src/stores/skinStore.ts`, `src/components/LayerPanel.tsx`)

1. **Optional Masks on Every Layer Type**:
   - Ordinary pixel layers, imported skin layers, Base Skin layers, and adjustment layers (`recolor`, `curves`, `hsv`) all support independently editable optional masks stored in `layerMasks` (`Map<string, Uint8ClampedArray>`).
   - **No mask by default**: Newly created layers—including newly created adjustment layers—start completely mask-free. Masks are created only when the user explicitly selects **Add White Mask**, **Add Black Mask**, or **Add Mask from Selection**.
   - **Deleting a mask**: Deleting a mask removes only the mask buffer and metadata flags (`maskEnabled`, `maskVisible`, `maskInverted`), restoring the layer's normal unmasked appearance without deleting or altering the layer's pixel buffer. When editing a mask, the Layer Panel's Trash Bin switches to mask-deletion mode (`data-trash-mode="mask"`).

2. **Create Mask from 2D Selection (`createMaskFromSelection`)**:
   - Available from both the compact **Add Mask** popover in the Layer Panel footer (`data-testid="layer-add-mask-btn"`) and every layer row's **More Actions** menu; disabled when no active selection exists.
   - Selected areas map to white (`255`) and unselected areas to black (`0`), preserving binary `0/1` irregular shapes and feathered grayscale `0..255` coverage masks at exact `64×64` / `64×32` dimensions.
   - The active 2D selection and layer pixel buffer stay untouched, and the newly created mask is automatically selected for editing (`activeMaskLayerId`).

3. **Editing Workflow, Compositing & Undo/Redo**:
   - Masked layers display a separate `32×32` `MaskThumbnail` linked beside the layer/adjustment thumbnail. Clicking the **layer thumbnail** switches back to editing layer pixels (or adjustment settings); clicking the **mask thumbnail** enters mask-editing mode with a clear `Editing Mask` banner (`View`, `Invert`, `Exit`) in the 2D editor and active ring indicators in the Layer Panel.
   - Existing brush, eraser, bucket fill, gradient, and shape tools route through `getActivePaintTarget()` when editing a mask and modify only mask data.
   - `compositeLayerStack()` applies optional `layerMasks` (respecting `maskEnabled`, `maskInverted`, and mask value × layer opacity) to both pixel layers (including isolated previews) and adjustment layers while keeping unmasked layers on a zero-overhead fast path. `ExportDialog.tsx` renders through `compositeLayerStack()` so PNG exports include all universal masks.
   - `HistoryManager` records full `'layer-mask'` discriminated entries for add, delete, reset/clear, and selection-mask replacements so every mask operation supports Undo/Redo alongside sparse mask-paint diffs (`isMask: true`).

4. **Native `.kssp` Persistence**:
   - `projectFormat.ts` writes `masks/mask_NNN.png` and mask flags (`maskEnabled`, `maskVisible`, `maskInverted`) strictly for layers that actually have a mask in `layerMasks`, keeping mask-free layers clean in `manifest.json`.
   - Persists optional `activeMaskLayerId` (validated against loaded masked layers) and safely loads older `.kssp` archives lacking `maskFile` without auto-generating empty masks.

5. **Tests**:
   - `src/engine/universalMasks.test.ts` — covers `createMaskFromSelection` (rectangular, irregular binary, grayscale coverage, `64×32` clipping), universal pixel/Base/isolated mask compositing, unmasked fast path, `.kssp` round-tripping with optional masks and `activeMaskLayerId`, legacy compatibility, and multi-masked compositing performance.

---

## Unified Custom Right-Click Context Menus (`src/engine/contextMenuRegistry.ts`, `src/engine/contextMenuBuilders.ts`, `src/components/StudioContextMenu.tsx`, `src/stores/contextMenuStore.ts`)

1. **Workspace Suppression & Native Text Input Preservation**:
   - Both `[data-testid="studio-workspace"]` (`src/App.tsx`) and portaled Radix UI overlays (`src/components/ui/popover.tsx`, `dialog.tsx`, `select.tsx`, `context-menu.tsx`) intercept `onContextMenu` using `shouldAllowNativeContextMenu(e.target)`.
   - Native browser context menus remain intact inside `<textarea>`, `[contenteditable]`, and text-editable `<input>` controls (`text`, `number`, `search`, `email`, `url`, `tel`, `password`) so standard Cut/Copy/Paste and spellcheck work everywhere text is entered, as well as outside the application workspace.

2. **Single-Host Anchored Menu & Unified Styling (`src/components/ui/context-menu.tsx`)**:
   - `useContextMenuStore` manages at most one open anchored menu (`anchorPoint`, `items`, `sourceKey`), dismisses active hover tooltips via `tooltipController.dismissAll()` on open, and mounts a single non-modal Radix dropdown (`StudioContextMenu`) positioned at a virtual `1×1` anchor via `resolveContextMenuPoint()` (supporting pointer coordinates plus `Shift+F10` / ContextMenu key target-center fallback).
   - Follows the square-corner dark graphite (`#16191e`) + vivid lime (`#84cc16`/`#bef264`) palette with keyboard Arrow/Enter/Space/Escape navigation, submenu positioning, and Radix `collisionPadding={8}` viewport edge clamping.

3. **Right-Drag Protection & Non-Destructive Surface Scoping**:
   - **2D Skin Canvas & Selection Bar (`TextureEditor.tsx`, `SelectionBar.tsx`)**: `isRightDragExceeded(..., 4)` defers right-button 2D panning until movement exceeds `4px` so panning suppresses the context menu while clean right-clicks open Cut/Copy/Paste/Clear, Select All (`Ctrl+A` via `selectAllCanvas()`), Select UV Face, Fill Selection (`fillActiveSelectionWithFg()`), Add/Replace Mask from Selection, Deselect, Transform (`Enter`/`Cancel`/`Reset`/Flip/Rotate), Color Sample, Undo/Redo, and 2D View options.
   - **3D Character Viewport (`SkinViewport.tsx`)**: Tracks right-drag orbit/pan thresholds (`4px`); clean right-clicks open camera presets/reset, 3D grids, lighting, background, model type, UV layer, turntable, animation controls, body part visibility, and optional non-destructive color sampling—never destructive pixel edits.
   - **Layers, Tools, Swatches, Curves, Presets & Recents**: Dedicated target-aware builders (`buildLayerMaskContextMenu`, `buildLayerRowContextMenu`, `buildLayerEmptyContextMenu`, `buildToolButtonContextMenu`, `buildToolbarContextMenu`, `buildColorSwatchContextMenu`, `buildCurveEditorContextMenu`, `buildBrushPresetContextMenu`, `buildRecentProjectContextMenu`) replace silent right-click deletions on palette swatches and curve points with explicit, safe action menus.

4. **Tests**:
   - `src/engine/contextMenu.test.ts` — tests `shouldAllowNativeContextMenu`, `isRightDragExceeded`, `resolveContextMenuPoint`, `normalizeContextMenuItems`, `activateContextMenuItem`, and all context menu builders across enabled/disabled, locked, mask-edit, selection, transform, and non-destructive 3D states.

---

## Minecraft Cape Gallery & 3D Preview (`src/engine/capeCatalog.ts`, `src/engine/capeValidation.ts`, `src/engine/capeGeometry.ts`, `src/engine/capeTextureCache.ts`, `src/components/CapeGalleryDialog.tsx`)

1. **Official Cape Collection (`/public/capes/*.png`, `capeCatalog.ts`)**:
   - Bundles **60 verified `64×32` official Minecraft cape textures** sourced from `textures.minecraft.net` via documented `minecraft.wiki` catalog records across 6 categories (**Events & Promos**, **Migration & Editions**, **Mojang & Studio Staff**, **Community & Contests**, **Personal & Special**, and **Holiday & Temporary**).
   - Every entry stores name, category, year, release date, edition, description, verifiable source label/URL, Minecraft Wiki reference, texture hash, and base-path-safe relative `./capes/<id>.png` texture URL.
   - `CapeGalleryDialog.tsx` offers live keyword search, category filters, instant click-to-equip cards rendering crisp `(1, 1, 10, 16)` nearest-neighbor front crops, and an inspector displaying front + `64×32` UV sheets and attribution metadata.

2. **3D Cape Mesh, Pivot Clearance & Animation Kinematics (`capeGeometry.ts`, `SkinRenderer.ts`)**:
   - Attaches a dedicated `10×16×1` pixel `capePivotGroup` / `capeMesh` to `upperBodyGroup` (`rotation.order = 'YXZ'`) at top-shoulder height `y = 12 * PX`, behind the back of both Base torso and active/inflated Outer jacket (`computeCapePivotZPx`), strictly excluded from `baseMeshes`/`outerMeshes` so `raycastPixel()` never paints or picks on capes.
   - Uses official Minecraft Java Edition `64×32` box UVs (`getCapeThreeFaceUVCoords` & `getCapeBoxFaceUvCorners`) with `NearestFilter`, `SRGBColorSpace`, and `generateMipmaps = false`.
   - `sampleCapeKinematics` computes natural backward pitch, breeze flutter, and run/walk swing across all 14 static poses and `idle`/`walk`/`run` cycles (`Animated` vs `Static` cape toggle) with dynamic leg/torso clearance (`computeCapeClearancePitchDeg`) while leaving `characterRoot.position.y` locked at `0.000000` during `idle`.

3. **Custom PNG Cape Import & Preview Independence (`capeValidation.ts`, `capeTextureCache.ts`)**:
   - `validateCapePngBytes` and `decodeCustomCapeFromFile` validate standard `64×32` and `2:1` HD PNGs (up to `1024×512`) while preserving alpha transparency and cleanly rejecting `64×64` player skin PNGs, non-PNG formats, and corrupted files before applying.
   - `CapeTextureCache` caches decoded `THREE.DataTexture` instances with LRU eviction (`maxEntries = 32`), concurrent fetch deduplication, and full WebGL cleanup on disposal.
   - Preview state lives exclusively in `useEditorStore` (`equippedCapeId`, `customCape`, `capeAnimated`, `showCapeGallery`) and never touches `useSkinStore` layers, pixels, `.kssp` archives, or exported skin PNGs.

4. **Tests**:
   - `src/engine/capeSystem.test.ts` — verifies all 60 catalog entries and `64×32` PNG files on disk, search/category filtering, PNG/dimension/skin rejection validation, `1×`/`2×` front-face crop extraction, cape UV & leg/torso clearance kinematics across poses/animations, `CapeTextureCache` LRU & disposal, 3D context menu integration, and 100% isolation from `useSkinStore` and exported composites.

---

## Resizable Split-Pane Workspace & Responsive Layout (`src/components/WorkspaceSplitPane.tsx`, `src/App.tsx`)

### 1. Architecture & Dependency
- **Library**: `react-resizable-panels` **^4.28.3** (`package.json`, `bun.lock`). Use the **v4** API: `Group` (with `orientation`), `Panel`, `Separator`, and `useGroupRef`. v3 names (`PanelGroup`, `PanelResizeHandle`, `direction`) do not exist in this version.
- **Component tree** (`App.tsx` → `main` → `WorkspaceSplitPane`):
  - `WorkspaceSplitPane` receives `layout` (`'split' | '3d' | '2d'`) from `useEditorStore` and renders `viewport={<SkinViewport />}` and `texture={<TextureEditor />}` as slots. `App.tsx` no longer wraps the two panes itself.
  - Desktop/tablet: `<Group id="workspace-split">` containing `<Panel id="workspace-viewport-pane">`, `<Separator aria-label="Resize panes">`, and `<Panel id="workspace-texture-pane">`.
  - Phone (split only): a plain flex column, **not** a `Group` (see §3).
- **Single-pane layouts** (`3d` / `2d`) render one `Panel` with `minSize: 0` and `maxSize: '100%'` so it fills the group. Toggling layouts remounts the panel; that is accepted.
- **Pane sizes are not duplicated** in React state. The library owns them. Do not add a mirrored `useState` for pane widths.

### 2. Panel Constraints & Defaults
- Constants at the top of `WorkspaceSplitPane.tsx`: `PANE_DEFAULT_SIZE = '50%'`, `PANE_MIN_SIZE = '30%'`, `PANE_MAX_SIZE = '70%'`. In split layout both panels receive these. Because the two panels fill the group, 30–70% on one pane is also the limit on the other.
- String percentages (`'30%'`) are required; bare numbers would be pixels in v4.
- The `Separator` is 2px wide, so panel percentages sum to about 99.8% (not 100%). This is expected, not a bug.
- Constraints are recomputed by the library on window resize. Verified at 1100, 1440, and 1920px. Do not add manual resize listeners.
- **Pitfall – imperative `setLayout` before both panels mount**: calling `groupRef.current.setLayout(...)` while only one panel is registered throws `Invalid 1 panel layout`, which crashes the app through `ErrorBoundary`. Do not restore saved split ratios on layout toggles without first checking that both panels are registered. Currently the split resets to 50/50 on return, which is intentional.

### 3. Responsive Breakpoints & Layout Behaviour
Breakpoints are read with `useMediaQuery()` (`useSyncExternalStore` over `matchMedia`), matching Tailwind's `md`/`lg` boundaries:

| Width | Split layout | Layers panel | Toolbar header |
| --- | --- | --- | --- |
| `< 768px` (phone, `PHONE_QUERY`) | One pane at a time, switched with **3D Viewer / 2D Texture** tabs in a bottom `role="tablist"` nav | Overlay drawer (`max-md:absolute`), starts **closed** | Scrolls sideways inside its own bar |
| `768–1023px` (tablet, `STACKED_QUERY`) | Panes **stacked vertically**, horizontal divider | Docked (288px) | No horizontal scroll |
| `≥ 1024px` (desktop) | Panes **side by side**, vertical divider | Docked (288px) | No horizontal scroll |

- **Phone mode is not a `Group`.** Both panes stay **mounted**; the inactive one gets `hidden` (the `display` class is applied to a plain `div`, not to a library `Panel`). This keeps the WebGL canvas and editor state alive across tab switches. Verified: the 3D canvas survived 2D→3D switching.
- **Pitfall**: never add `hidden`/`display:none` to a library `Panel`. The library sets inline `display: flex`, which overrides class-based hiding and breaks its size accounting.
- `editorStore.ts` sets the initial `showLayerPanel` from `matchMedia('(min-width: 768px)')`, so the Layers panel starts closed on phones. Toggle state is not persisted.
- `index.html` uses `viewport-fit=cover`. The phone tab bar uses `pb-[max(0.375rem,env(safe-area-inset-bottom))]` to respect notches and home indicators.
- `index.css` sets `html { touch-action: manipulation }` (no double-tap zoom) and `body { overscroll-behavior: none }`. Pinch-zoom is intentionally **not** disabled, for accessibility. Canvases keep their own `touch-none`.
- **Phone interaction**: the 2D editor and 3D viewer keep their existing pointer handling. The tab bar's buttons are `min-h-11` (44px).

### 4. Resize Handle (Divider) Implementation
- **Visible line**: the `Separator` itself is the 2px line, `bg-[#2b303a]` (horizontal: `h-full w-0.5 cursor-col-resize`; vertical: `h-0.5 w-full cursor-row-resize`).
- **Grab area**: a transparent `::before` overlay, `-inset-x-[5px]` (horizontal) or `-inset-y-[5px]` (vertical), giving a **12px** hit target without taking layout space. The overlay extends 5px into each pane, which is acceptable because toolbar controls have 10px padding.
- **Grip**: `::after`, `h-12 w-[3px]` centred on the line (`h-[3px] w-12` when vertical), colour `#3a414e`.
- **States** via `data-separator` (set by the library, not by React): `hover` → line `#3e4654`, grip `#5b6577`; `focus` (keyboard) → line `#84cc16/70`, grip `#a3e635`; `active` (dragging) → line `#84cc16`, grip `#a3e635`. Transitions are `150ms`; no glow or animation.
- The separator has `touch-none select-none` and `focus-visible:outline-none`. Keyboard resizing comes from the library's `role="separator"` behaviour.
- **Pitfall**: do not reintroduce a wide separator element. A 12px layout-width gap leaves visible background between the toolbars (this was fixed once already, see §5).

### 5. Toolbar Alignment & Shared Styling
- Both pane top toolbars (`SkinViewport.tsx` ~line 1150 and `TextureEditor.tsx` ~line 2200) use the **same** classes: `min-h-[5.6rem] shrink-0 flex-wrap content-center items-center justify-between gap-x-2 gap-y-1 border-b border-[#2b303a] bg-[#16191e] px-2.5 py-1`. Keep them identical when editing either one.
- They meet the divider edge-to-edge with no gap. Verified at 1100, 1440, and 1920px: header right edge = separator left edge, and header left edge = separator right edge.
- **Height**: both measure `89.6px` when content wraps to two rows (1440px and 1920px). At narrow widths (e.g. 1100px) the 3D toolbar can wrap a third row and be about 3px taller. This is a known trade-off: a fixed height would clip wrapped content.
- The 3D toolbar's first tool group is `flex min-w-0 flex-wrap` (not `shrink-0`). Without this, the group overflowed and was clipped in narrow panes.
- **Toolbar header overflow**: `Toolbar.tsx` uses `overflow-x-auto` below `lg` (hidden scrollbar) and `lg:overflow-visible` on desktop. Do not apply `overflow-x-auto` to the desktop header, because it would clip menus.
- **Pane borders**: `TextureEditor`'s root no longer has its own border; the divider is the only boundary. Do not re-add `border-l`/`border-t` to pane roots (this caused the original double-border artifact).
- **Layer panel on phones**: `LayerPanel.tsx` root adds `max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:w-[min(18rem,88vw)] max-md:shadow-2xl`. Desktop classes are unchanged.

### 6. Development Guidelines & Pitfalls
- **Do not** use `groupRef.setLayout` or persisted layouts without checking panel registration (see §2).
- **Do not** put `hidden` on a library `Panel` (see §3).
- **Do not** use bare numbers for `minSize`/`maxSize` (pixels in v4).
- **Do not** wrap both panes in another flex container with `lg:flex-row`; the `Group` owns the flex direction through `orientation`.
- The `Group` is `flex min-h-0 min-w-0 flex-1 overflow-hidden` and each `Panel` sets `overflow: hidden` inline, so pane content cannot spill into the opposite pane. Keep both.
- **Canvas sizing**: `SkinRenderer` observes its container with `ResizeObserver`, so the 3D view adapts to panel resizes. `TextureEditor` measures its container only on explicit fit (`fit2dSeq`); re-fit after large layout changes if the 2D view looks wrong.
- **Vite dev server**: `vite.config.ts` sets `server.allowedHosts: ['.e2b.app']` so the sandbox live-preview host isn't rejected with HTTP 403. Leave this in place; remove it only if the preview host changes.
- **Verification**: there is no automated layout test. Layout was verified in headless Chromium with Playwright at 390, 820, 1100, 1440, and 1920px, checking pane percentages after drags, horizontal overflow (`document.documentElement.scrollWidth === innerWidth`), tab switching, canvas survival, and toolbar edge alignment. Run `npx tsc --noEmit`, `npx vite build`, and `npx --yes tsx --test src/engine/*.test.ts` after layout changes.
- **Known gaps** (not yet implemented): toolbar icon buttons remain 24px (below the 44px touch guideline); on phones the top toolbar's right-hand controls (Split/3D/2D, Layers, Export) need a sideways scroll to reach; dialogs, popovers, and context menus have not been audited at phone width; the split ratio is not restored after a single-pane layout.

---

## Build Configuration & Code Splitting (`vite.config.ts`, `src/App.tsx`, `src/hooks/useMountOnce.ts`)

1. **Native config loader**: `vite.config.ts` uses `import.meta.dirname` (not `__dirname`) for every path, so Vite's `configLoader: 'native'` warning does not appear. Do not reintroduce `__dirname`, `require`, or other CommonJS globals, and do not set `VITE_CONFIG_NATIVE_IGNORE_WARNING`.
2. **Vendor chunks** (`build.rolldownOptions.output.codeSplitting.groups`): `vendor-react` (`react`, `react-dom`, `scheduler`) and `vendor-ui` (`@radix-ui`, `@floating-ui`, `react-remove-scroll`, `react-resizable-panels`, `lucide-react`, `class-variance-authority`, `clsx`, `tailwind-merge`). Without these groups the entry chunk stays above 500 kB.
3. **3D viewport is lazy**: `App.tsx` loads `SkinViewport` with `React.lazy` inside a `Suspense` boundary (`ViewportLoading` fallback). Three.js is imported only by `src/engine/SkinRenderer.ts` and `src/engine/capeTextureCache.ts`, so it ends up in the `SkinViewport-*.js` chunk. The 2D editor renders without waiting for it. Do not add static imports of `SkinRenderer` or `three` to modules that load with the shell.
4. **Dialogs load on first open**: `ImportSkinDialog`, `ExportDialog`, `CapeGalleryDialog`, `RecentProjectsDialog`, and `ColorAdjustDialog` are lazy. Each is mounted through `useMountOnce(open)`, which mounts it on first open and keeps it mounted afterwards, so its internal state survives close and reopen. `NewSkinDialog`, `RecoveryDialog`, `SaveProjectAsDialog`, `UnsavedChangesDialog`, and Toolbar's `HelpDialog`/`AboutDialog` are still eager.
5. **Base path**: the production build prefixes every chunk URL with `/KusumaraSkinStudio/`. Lazy chunks were checked in `vite preview` under that base path.

**Measured results (`bun run build`):**

| Output | Before | After |
| --- | --- | --- |
| Entry JS (`index-*.js`) | 1,704.47 kB (468.42 kB gzip) | 423.01 kB (111.52 kB gzip) |
| `SkinViewport-*.js` (3D, lazy) | — | 676.57 kB (167.21 kB gzip) |
| `vendor-react-*.js` | — | 217.54 kB (68.03 kB gzip) |
| `vendor-ui-*.js` | — | 288.92 kB (92.12 kB gzip) |
| CSS | 61.98 kB | 61.98 kB |

**Remaining warning**: Vite still reports one chunk above 500 kB, the lazy 3D chunk. Nearly all of Three.js is included because the renderer uses most of `three.core.js`, so it cannot be split further. Do not raise `build.chunkSizeWarningLimit` to hide it.

**Verification notes**: `npx tsc --noEmit` (the `lint` script) and the 167 engine tests pass. The production build (served under the base path) and the dev server both load the 3D viewport, the 2D editor, and the layer panel with no runtime errors. Import a PNG through the lazy Import dialog, then export a PNG through the lazy Export dialog. Split-pane dragging and view switching still work. The only failed request in the sandbox is the Google Fonts stylesheet, which the sandbox cannot reach.

---

## 2D Canvas Wheel Zoom (`src/components/TextureEditor.tsx`)

- The 2D well (`containerRef`) zooms with the vertical wheel, one level per accumulated 40 px (`WHEEL_ZOOM_STEP_PX`). Horizontal wheel events (`deltaY === 0`) are ignored and keep their default behaviour. Ctrl+wheel (trackpad pinch) also zooms the editor and is prevented.
- The listener is attached natively with `{ passive: false }` in a `useEffect` and removed on cleanup. Do not use React `onWheel` with `preventDefault()`. React registers wheel listeners as passive, so the call is ignored and the browser logs "Unable to preventDefault inside passive event listener invocation."
- Other wheel handlers must not call `preventDefault()`. `SelectionBar` only calls `stopPropagation()`, and the 3D viewport's OrbitControls manage their own listeners.

---

## Separate Selection to New Layer (`src/engine/selectionWorkflow.ts`, `src/engine/selectionTransform.ts`, `src/stores/skinStore.ts`, `src/components/SelectionBar.tsx`)

- **Action**: the `Separate` button in the floating selection bar (`data-testid="selection-separate-layer-btn"`) calls `separateSelectionToNewLayer()`. It copies only the selected texels of the active layer into a new paint layer named `Separated Selection`, placed directly above the source.
- **Pixel extraction**: `extractSelectionToBuffer()` returns a full-size texture buffer. Selected texels keep their original indices, and everything else is transparent (`0,0,0,0`). Rectangles and masks are clamped to the texture bounds, so edge-touching selections are handled. The source buffer is never modified. `countSelectedPixels()` drives the disabled state.
- **Properties**: the new layer inherits `visible`, `opacity`, and `blendMode`. It is unlocked and has no mask. The source mask is not copied.
- **Guards**: the action is blocked with a toast or disabled during a live transform, with no selection, with a selection that covers no texels, on adjustment layers, and while mask editing is active.
- **History**: one `layer-add` entry labelled `Separate Selection to New Layer`. Undo removes the layer and restores the selection to the previous layer. Redo restores it with identical pixels.
- **Store action**: `separateSelectionToNewLayer(sourceLayerId, pixels)` in `skinStore.ts` mirrors `duplicateLayer`, but takes the pixel buffer as an argument and does not copy the source mask.
- **Tests**: `src/engine/separateSelection.test.ts` covers the store action, undo/redo, repeated operations, and the guards. `src/engine/selectionTransform.test.ts` covers extraction for rectangles, masks, edges, 64×32 skins, and empty selections. `separateSelection.test.ts` stubs `window.setTimeout` because `editorStore.showToast` needs it.

---

## Selection Tools: Ellipse, Magic Wand, Invert, Grow/Shrink (`src/engine/selectionOps.ts`)

- **Shapes**: `SelectionShapeMode` is `'rect' | 'freehand' | 'ellipse' | 'wand'`. Ellipse and wand are items in the Selection tool group (`workspaceTools.ts`), next to Rectangle and Freehand. Items have no required shortcut now. `shortcut` is a display-only hint that is optional.
- **Ellipse**: the drag path is the same as Rectangle. Preview and commit call `ellipseSelectionFromRect()`, which tests texel centers against the inscribed ellipse.
- **Magic Wand**: a single click on the active layer's buffer calls `magicWandSelection()`. Distance is the largest per-channel RGBA difference. `wandTolerance` (0–100, default 20) maps onto 0–255. `wandContiguous` chooses a 4-connected flood fill or every matching texel. Settings live in `settingsByTool.select` and are set via `setWandTolerance` and `setWandContiguous`.
- **Invert / Grow / Shrink**: `invertSelection()` and `growOrShrinkSelection()` run in `selectionWorkflow.ts` as `invertActiveSelection()` and `growActiveSelection(±1)`. Grow and shrink use a square structuring element, so corners stay square. Growing is clamped to the texture. Shrinking treats texels outside the texture as unselected, so edge selections erode from the edge. A shrink that would leave nothing keeps the selection and shows a toast.
- **Mask representation**: every operation returns a normalized `SelectionRect` with a full-size mask, via `maskToSelectionRect()`, or `null` when empty. Inputs are never mutated. Selection changes are not recorded in history, which matches the existing selection behaviour.
- **Not implemented yet**: feather (selection masks are binary, so feathering needs a soft-mask model), polygonal lasso, and saved or named selections.
- **Tests**: `src/engine/selectionOps.test.ts` (11 tests).

## Tone & Color Adjustment Layer (`src/engine/toneAdjust.ts`, `src/engine/adjustmentCompositor.ts`, `src/components/AdjustmentSettingsPanel.tsx`)

1. **Non-destructive type**: `AdjustmentType` includes `'tone'`. Parameters live in `SkinLayer.tone` (`ToneParams`) and never touch pixel buffers. The layer is created from **Add Adjustment → Tone & Color** (`LayerPanel.tsx`) or the layer context menu.
2. **Parameters** (`clampToneParams` sanitizes them): `exposure` (−3…+3 EV), `brightness` and `contrast` (−100…+100), `gamma` (0.1…3), `temperature` and `tint` (−100…+100), `grayscale`, `invert`, and `posterize` (0 = off, 2…32 levels). Operations run in a fixed order: exposure → brightness → contrast → gamma → temperature → tint → grayscale → posterize → invert. Math runs on sRGB 0–255 values, not linear light.
3. **Pipeline**: `applyAdjustmentLayerToBuffer` builds a tonal lookup table once per pass and then applies the per-pixel ops. Opacity, masks (including `maskInverted`), and transparent pixels follow the same rules as the other adjustment types. An identity layer is skipped.
4. **Editing & history**: sliders, switches, and **Reset Tone & Color** in `AdjustmentSettingsPanel.tsx` use `updateAdjustmentParams` with coalesced slider steps, so each drag makes one undo step. Duplicating, copying metadata (`cloneSkinLayerMeta`), and history snapshots all carry `tone`.
5. **Persistence**: `projectFormat.ts` saves `tone` in `manifest.json` and validates each field on load, falling back to defaults for missing or invalid values.
6. **Tests**: `src/engine/toneAdjust.test.ts` covers identity, exposure clamping, invert and grayscale, posterize, temperature direction, parameter sanitizing, transparency and opacity handling, black-mask bypass, clone metadata, and a `.kssp` save/load round trip.
7. **Not yet implemented**: Levels, Color Balance, Exposure/Gamma as separate layers, color lookup/palette mapping, clipping to the layer below, and a non-destructive option in `ColorAdjustDialog`.

## Custom Background Color Picker (`src/components/ViewSettingsPanel.tsx`, `src/components/ColorPicker.tsx`, `src/engine/backgroundPreviewBus.ts`)

1. **Root cause**: the Custom Background control was a native `<input type="color">` whose `onChange` wrote `viewport.customBackground` to `editorStore` on every pointer move. Each write replaced the `viewport` object, re-rendering `SkinViewport` and rerunning its `[viewport]` settings effect. Baseline: each native `input` event cost a median of 4.2 ms, p95 12.5 ms, and max 23.7 ms on the main thread, before any WebGL work.
2. **App-styled popover**: the control is a trigger styled like `PaneColorPickerButton` (swatch + mono HEX). It opens a `Popover` containing the shared `ColorPicker` in controlled mode (`value`, `onPreview`, `onCommit`). Foreground-only tools (eyedropper, paste, recent, palette) are hidden in that mode.
3. **Transient drag path**: during drags, `ColorPicker` keeps HSV in refs and calls `onPreview` from its rAF throttle. The preview goes through `backgroundPreviewBus` to `SkinViewport`, which calls `SkinRenderer.previewCustomBackground()` (one reused `THREE.Color`, no store writes). The store is written once on commit (pointer-up, or each valid HEX/RGB entry). `clear()` runs on commit and when the popover closes.
4. **Sync fix**: `ColorPicker` skips its external color-sync effect when the incoming color equals its own last committed color. Re-deriving HSV from 8-bit RGB lost hue at low brightness and snapped the hue slider.
5. **Measured**: synthetic `pointermove` dispatch on the SV area, median 0.9 ms, p95 1.0 ms, max 1.3 ms, with the store untouched during the drag. This measures handler cost, not the native input path, so it is not a direct like-for-like comparison with the baseline above.
6. **Verified** (production build, `/tmp/pw/bg-new.mjs`): SV drags (synthetic and real mouse), hue drag (ends at 359, no snap-back), valid HEX and RGB entry, 10 open/close cycles, Escape closes only the picker and leaves the parent panel open, no console warnings or errors.
7. **Not yet tested**: low-end hardware, touch input, and a mid-drag screenshot of the 3D background. Both were on the plan but not run.

## Make Opaque (Alpha Editing) (`src/engine/alphaRule.ts`, `src/engine/alphaOps.ts`, `src/engine/alphaWorkflow.ts`, `src/engine/adjustmentCompositor.ts`, `src/components/AlphaOperationsDialog.tsx`)

- **Rule** (`makeOpaqueAlpha(alpha, weight)`): alpha 1–254 moves to 255. Alpha 0 and 255 are never changed. RGB is kept (straight alpha). An optional weight in 0..1 scales the change, which is how selection and layer-mask coverage are applied.
- **Raster apply** (`makeTranslucentPixelsOpaque`): writes alpha only on the active layer. Scope is the whole layer or the current selection. Selection bounds and the layer mask are respected. The result is one `commitHistory` entry holding the old RGBA for every changed pixel, so undo restores the original data exactly.
- **Preview**: `countMakeOpaqueCandidates` counts pixels that would change without mutating the buffer. The dialog shows this count before applying.
- **Non-destructive**: an `alpha` adjustment layer (Make Opaque) uses the same `makeOpaqueAlpha` rule inside `applyAdjustmentLayerToBuffer`. It honors layer opacity and the mask, and the source layer is unchanged.
- **Entry points**: layer right-click menu "Alpha Operations…" (raster layers only) opens `AlphaOperationsDialog`. The layer stack menu has "New Make Opaque Layer".
- **Project format**: `alpha` is in the adjustment-type whitelist in `projectFormat.ts`.
- **Tests**: `src/engine/alphaOps.test.ts` covers the rule, weight scaling, alpha 0 preservation, selection scope, layer-mask blocking, undo reversal, and the adjustment layer.
- **Not implemented**: a separate "only partially transparent" toggle. The rule already leaves alpha 255 unchanged, so "all visible" and "partial only" give the same result.

## Constrain Drawing to Skin Area (`src/engine/drawConstraint.ts`, `src/engine/PaintingEngine.ts`, `src/engine/advancedBrushes.ts`, `src/engine/skinDesignBrushes.ts`, `src/components/BrushSettingsPanel.tsx`)

- **Modes** (`DrawConstraintMode`, stored in `toolStore.drawConstraint`):
  - `unrestricted` (Off): no mask.
  - `skin-regions`: only pixels inside recognized Minecraft UV rects for the active model (classic or slim) and layer (base or outer).
  - `uv-region`: only the body part selected in the part selector. Disabled until a part is selected.
- **Source of truth**: `getSkinUVRects` in `SkinUV.ts`. The mask is built from the rects, so the Skin Regions mask is exactly the union of the UV rects. Unused texture space is blocked unless the mode is Off.
- **Caching**: `getDrawConstraintMask` caches each mask by (mode, model, format, layer, part). Pointer moves do not rebuild it.
- **Enforcement at the pixel-write stage**, not by visual clipping:
  - `PaintContext.drawMask` is checked in `isPixelAllowed`, which all pencil/brush/eraser writes pass through via `expandWithSymmetry` and `applyPixelsToBuffer`.
  - `isFloodAllowed` applies it during bucket fill, so the fill cannot leak through blocked pixels.
  - Advanced and design brushes write through `recordPixelWrite(ctx, …)`, which rejects any pixel where `drawMask[idx] !== 1`.
  - Fill Selection (`selectionWorkflow.ts`) passes the mask too.
  - All seven paint-context sites in `TextureEditor.tsx` and `SkinViewport.tsx` pass `drawMask`.
- **UI**: a "Constrain to Skin Area" control in the brush settings popover, shown for pixel tools that have size or opacity. It has tooltips, an active-mode label, and pressed state. Styling follows the dark-gray and lime theme.
- **Tests**: `src/engine/drawConstraint.test.ts` covers the classic and slim masks, the outer layer, a single part, 64x32 layouts, large brush stamps, erasing near a boundary, bucket fill containment, and the no-mask path.
- **Known gap**: "Current UV Part" is shown as inactive but not visually disabled while no part is selected. Clicks are ignored, and the tooltip says to select a part first.

## Per-Body-Part Inner & Outer Layer Visibility (`src/engine/partVisibility.ts`, `src/stores/editorStore.ts`, `src/engine/SkinRenderer.ts`, `src/components/PartsVisibilityPanel.tsx`, `src/engine/projectFormat.ts`)

- **State**: `editorStore.partLayerVisibility` is a `BodyPartLayerVisibility` (`{ inner, outer }`, each a map from the six body parts to boolean). It is 3D-preview state only. The 2D texture, layer buffers, and exported PNG are never modified.
- **Actions**: `togglePartLayerVisibility(kind, part)` changes one part on one layer. `setLayerKindVisibility(kind, visible)` changes all six parts of one layer type and leaves the other type alone. `resetPartLayerVisibility()` restores everything to visible. `togglePartVisibility(part)` is the whole-part toggle used by the 3D context menu and sets both layers of that part.
- **Renderer**: `SkinRenderer.setPartVisibility` stores the two maps and calls `applyEffectiveVisibility`, which sets `mesh.visible` on each inner and outer mesh. Hidden geometry is not drawn and is skipped by raycasting (the raycaster only tests visible meshes). Meshes are not rebuilt, so toggling is immediate and the camera does not move. Build-time visibility also reads the same maps, so a model switch (classic and slim rebuild the meshes) keeps the current toggles.
- **Cape**: the cape is attached to the body's base skin, so it follows `inner.body`.
- **UI**: the 3D viewport's "Body part visibility controls" popover (the "Parts N/6" button) shows one row per part with Inner and Outer toggles. Each column has its own Show and Hide buttons, plus a "Reset all visibility" button. Counts in the headers update as you toggle. Toggles are ordinary buttons with `aria-pressed`, tooltips, and lime active styling.
- **Persistence**: `.kssp` projects save the maps as `editorSettings.partLayerVisibility`, validated on load (missing or invalid entries default to visible). Projects without this field load with all parts visible, so state never carries over from the previously open project.
- **Tests**: `src/engine/partLayerVisibility.test.ts` covers the four inner/outer combinations per part, that single-part and single-layer changes leave all others untouched, the global per-layer actions, the whole-part toggle, reset, and the project round trip.
- **Browser check**: `/tmp/pw/parts-ui.mjs` (production build) toggled individual inner and outer parts, hid and showed each layer type globally, and reset. Button states matched expectations, with no console messages.
- **Not verified**: per-pixel rendering of every part in a screenshot, model switching and skin replacement in the browser, and context-menu per-part toggles in the browser. These are covered only by the unit tests and code review.

## Alpha Operations: Make Opaque, Remove Translucency, Remove All Transparency (`src/engine/alphaRule.ts`, `src/engine/alphaOps.ts`, `src/engine/alphaWorkflow.ts`, `src/engine/HistoryManager.ts`, `src/stores/skinStore.ts`, `src/components/AlphaOperationsDialog.tsx`)

All three operations change alpha only. RGB is stored exactly as before, and dimensions and UV mapping are unchanged.

| Operation | Alpha 0 | Alpha 1–254 | Alpha 255 |
|---|---|---|---|
| Make Opaque | unchanged | becomes 255 | unchanged |
| Remove Translucency | unchanged | becomes 0 | unchanged |
| Remove All Transparency | becomes 255 | becomes 255 | unchanged |

- **Rules**: `applyAlphaOperationRule(op, alpha, weight)` in `alphaRule.ts`. The optional weight (0..1) scales the move. It is how selection and layer-mask coverage apply. Weight 0 changes nothing.
- **Raster path**: `applyAlphaOperationToBuffer` in `alphaOps.ts` writes alpha in place and returns `PixelChange[]`. `countAlphaOperationCandidates` gives the preview count without writing.
- **Scopes** (`AlphaScope`): `layer` (active raster layer), `selection` (active layer, limited to the selection and its mask), and `all-visible` (every visible, unlocked raster layer, with each layer's own mask). Locked, hidden, and adjustment layers are skipped. Masks are never modified.
- **Undo/redo**: one history entry per operation. Single-layer scopes use the existing `pixels` entry. All visible layers use a new `pixels-batch` entry, which stores one change list per layer. Undo and redo restore each layer's original alpha and its `isModified` flag.
- **Dialog**: "Alpha Operations" lists the three operations with tooltips. Remove All Transparency shows a red warning that invisible pixels (often black) will appear. A live count shows how many pixels would change. Nothing is applied until Apply. "Add Alpha Layer (non-destructive)" is offered for Make Opaque only.
- **Non-destructive scope**: the Alpha adjustment layer supports Make Opaque only. Remove Translucency and Remove All Transparency are raster-only, so they always write to the layer's pixels and are undoable.
- **Tests**: `src/engine/alphaOperations.test.ts` checks exact results for alpha 0, 1, 127, 254, and 255 for each operation. It also checks that RGB is unchanged, counts against a brute-force recount, weights, selection and mask limits, and the all-visible batch (visible layers change, locked layers do not, one undo restores all layers, redo reapplies).
- **Browser check**: `/tmp/pw/alpha-ui.mjs` opened the dialog from the layer menu and confirmed the three operations, the warning, and the scope controls. No console messages.
- **Not verified**: applying the operations in the browser and checking the result pixels; Remove Translucency on a layer with real translucent pixels.


## Viewport Appearance: 2D and 3D (`src/engine/viewportAppearance.ts`, `src/engine/viewportPreferences.ts`, `src/engine/preferenceStorage.ts`, `src/stores/viewportAppearanceStore.ts`, `src/components/ViewportAppearancePanels.tsx`, `src/engine/SkinRenderer.ts`, `src/components/TextureEditor.tsx`)

Display-only settings for the 2D texture editor and the 3D preview. They never change skin pixels, layers, history, or exported files, and they are not stored in project files.

- **2D appearance** (toolbar button next to the 2D grid toggle): background presets and a custom colour (a preset sets the backdrop and both checkerboard tiles, so it is visible with the checkerboard on or off; a custom colour sets the backdrop and dark tile), transparency checkerboard (on/off, tile size Auto/4/6/8/12/16/24/32 px, light and dark tile colours, contrast), pixel grid colour, opacity, thickness (1–3 px) and auto-zoom visibility, and an optional background grid every 8 texels. The checkerboard is a cached canvas pattern, rebuilt only when its tile size or colours change.
- **3D grid style** (inside the 3D View popover, under Pixel Grid): adaptive or custom line colour, thickness 0.5–3 px, and optional fade when texels shrink below about 2 screen pixels. These are shader uniforms, so changes do not rebuild meshes or textures.
- **Reset** buttons restore defaults for each viewport independently. The defaults reproduce the previous look (checker `#232830`/`#1b1f26`, white grid at 6.5%, grid shown from 4x zoom, adaptive 3D ink).
- **Persistence:** 2D appearance and 3D grid style are saved in localStorage under `kusumara.viewportAppearance.v1`. The 2D grid toggle, 3D background, 3D grid visibility and opacity are saved under `kusumara.viewportPrefs.v1`. Values are clamped on load, and malformed values fall back to defaults.
- Grid lines are snapped to texel boundaries in device pixels.

Tests: `viewportAppearance.test.ts` (defaults, contrast, checker sizing, grid visibility, normalization) and `viewportAppearanceStore.test.ts` (2D and 3D state stay independent, each reset is scoped). Browser-checked on the production build (port 4173): 2D popover changes and persistence, reset, 3D grid style section, and no console warnings.

## Responsive Breakpoints (`src/lib/responsive.ts`, `src/components/WorkspaceSplitPane.tsx`)

Layout decisions read shared media queries from `src/lib/responsive.ts`; don't hard-code widths elsewhere.

- **Phone** (`PHONE_QUERY`): `max-width: 767.98px`, or `max-height: 500px` with a coarse pointer (phones in landscape). Shows one pane at a time with 3D Viewer / 2D Texture tabs.
- **Stacked** (`STACKED_QUERY`): `max-width: 1023.98px`. Tablets and narrow laptops stack the 3D and 2D panes vertically with the resizable divider.
- **Docked Layers panel** (`isDockedLayersViewport()`): open by default when the viewport is at least 768 px wide and not a short touch viewport (`not` cannot follow `and` in a media query, so the check is composed in code), so the panel doesn't cover the editor on first load.
- Verified on production build at 1440×900, 1280×720, 1024×768, 820×1180, 844×390, and 390×844 for horizontal overflow and off-screen controls (none found). The console was clean.

## Checkerboard Pattern Presets (`src/engine/checkerPatterns.ts`, `src/engine/advancedBrushes.ts`, `src/engine/brushStrokeRunner.ts`, `src/components/BrushSettingsPanel.tsx`)

The Pattern Stamp brush has a Checkerboard group with three presets. Each preset is an N×N texel tile made of N/2-pixel cells:

- `checker-2` (Checker 2×2): 1-pixel checks.
- `checker-4` (Checker 4×4): 2-pixel cells.
- `checker-8` (Checker 8×8): 4-pixel cells.

**Selection:** click a preset in the Checkerboard group of the Pattern Stamp settings. The selected preset is highlighted in lime, and the thumbnail and the right-hand preview show the real tile. Pattern Scale is hidden for these presets because their size is fixed.

**Painting:**

- The phase is anchored to absolute atlas texels, not to the brush centre. A stroke keeps one continuous checkerboard across pointer samples and across strokes, and it never restarts at the cursor.
- The brush footprint (brush size) is filled using the tile. Transparent cells (tile value 0) are skipped, so existing pixels are kept. Opaque colour is written exactly when opacity is 100%.
- Flip H and Flip V transform the tile (and invert the 2×2 phase). Brush rotation is snapped to 90° steps, so output stays pixel-perfect.
- Surface orientation in 3D is ignored for these presets. Orientation changes mid-stroke would shift the phase, so the fixed brush rotation is used.
- Writes go through the same paint gate as other brushes (`expandWithSymmetry` / `recordPixelWrite`). This enforces texture bounds for 64×64 and 64×32, the active selection, layer masks, visibility, and body-part restrictions. A stroke is one undo step.

**Shared 2D/3D path:** both viewports use `BrushStrokeSession` and `applyTextureBrush`, so the preset tiles and painting logic are identical.

**Tests:** `checkerPatterns.test.ts` (tile arrangement, absolute phase, flips, rotation, snapping) and `checkerPatterns.paint.test.ts` (painted texels match the tile at all three sizes, continuity across samples and strokes, texture boundaries, selection, body-part restriction, undo/redo, and transparent cells preserved).

**Not yet verified:** UV seam behaviour for strokes that cross face boundaries in 3D was not tested separately. It relies on the existing interpolation and paint gate.
