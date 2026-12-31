# AGENT.md - Minecraft Skin Studio Architecture & Skin Import System

## 1. Overview & Architecture

Minecraft Skin Studio is a client-side React 19 + TypeScript + Vite single-page application built with Tailwind CSS v4, Three.js, and Zustand. It provides a dual-pane creative environment for authoring 64×64 modern and 64×32 legacy Minecraft Java Edition skins.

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
