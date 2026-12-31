import type { SkinModelType } from '../types/skin';
import {
  SkinImportError,
  prepareSkinPreviewFromBlob,
  validatePngSkinBytes,
  type ImportedSkinPreview,
} from './SkinImporter';

const MINECRAFT_USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_SKIN_DOWNLOAD_BYTES = 5 * 1024 * 1024; // 5 MB safety cap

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

export interface RemoteImportOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  preparePreviewFn?: typeof prepareSkinPreviewFromBlob;
}

/**
 * Validates a Minecraft Java Edition username (3-16 chars, alphanumeric + underscore).
 */
export function validateMinecraftUsername(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new SkinImportError('INVALID_USERNAME', 'Please enter a Minecraft Java username.');
  }
  if (!MINECRAFT_USERNAME_RE.test(trimmed)) {
    throw new SkinImportError(
      'INVALID_USERNAME',
      'Invalid Minecraft username. Java usernames must be 3–16 characters (letters, numbers, and underscores only).',
    );
  }
  return trimmed;
}

/**
 * Validates and normalizes a direct http(s) URL pointing to a skin image.
 */
export function validateSkinUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new SkinImportError('INVALID_URL', 'Please enter a direct URL to a skin PNG.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SkinImportError(
      'INVALID_URL',
      'Invalid URL format. Enter a complete URL starting with https:// or http://.',
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SkinImportError(
      'INVALID_URL',
      'Unsupported URL protocol. Only http:// and https:// URLs are supported.',
    );
  }
  if (parsed.protocol === 'http:' && parsed.hostname === 'textures.minecraft.net') {
    parsed.protocol = 'https:';
  }
  return parsed;
}

/**
 * Classifies browser fetch exceptions into actionable, CORS-aware user errors.
 */
export function classifyFetchFailure(
  err: unknown,
  context: 'provider' | 'url',
  timedOut: boolean,
  userAborted: boolean,
): SkinImportError {
  if (err instanceof SkinImportError) return err;
  if (userAborted || (err instanceof DOMException && err.name === 'AbortError' && !timedOut)) {
    return new SkinImportError('CANCELLED', 'Import cancelled.');
  }
  if (timedOut || (err instanceof DOMException && err.name === 'TimeoutError')) {
    return new SkinImportError(
      'NETWORK_TIMEOUT',
      'Request timed out. The remote server did not respond in time.',
    );
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new SkinImportError(
      'NETWORK_OFFLINE',
      'No internet connection detected. Please check your network and try again.',
    );
  }
  if (context === 'provider') {
    return new SkinImportError(
      'PROVIDER_CORS_OR_NETWORK',
      'Unable to reach skin API providers from your browser due to network connectivity or cross-origin (CORS) restrictions. Try uploading a local PNG or pasting a direct skin URL.',
    );
  }
  return new SkinImportError(
    'URL_CORS_OR_NETWORK',
    'Unable to download this image from the browser. The remote server may not allow cross-origin (CORS) access, or the URL could not be reached.',
  );
}

export async function fetchWithTimeout(
  url: string,
  context: 'provider' | 'url',
  options?: RemoteImportOptions,
): Promise<Response> {
  const fetchImpl = options?.fetchFn ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      throw new SkinImportError('CANCELLED', 'Import cancelled.');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetchImpl(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    });
  } catch (err) {
    throw classifyFetchFailure(
      err,
      context,
      timedOut,
      Boolean(options?.signal?.aborted),
    );
  } finally {
    globalThis.clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function downloadAndValidatePngBlob(
  imageUrl: string,
  options?: RemoteImportOptions,
): Promise<Blob> {
  const res = await fetchWithTimeout(imageUrl, 'url', options);

  if (res.status === 404) {
    throw new SkinImportError('URL_NOT_FOUND', 'Skin image not found at this URL (HTTP 404).');
  }
  if (res.status === 401 || res.status === 403) {
    throw new SkinImportError(
      'URL_FORBIDDEN',
      `The remote host denied access to this image (HTTP ${res.status}).`,
    );
  }
  if (res.status === 429) {
    throw new SkinImportError(
      'URL_RATE_LIMITED',
      'Too many requests to the image host (HTTP 429). Please try again shortly.',
    );
  }
  if (res.status >= 500) {
    throw new SkinImportError(
      'URL_UNAVAILABLE',
      `The remote image server returned an error (HTTP ${res.status}).`,
    );
  }
  if (!res.ok) {
    throw new SkinImportError(
      'URL_FETCH_FAILED',
      `Failed to fetch image from URL (HTTP ${res.status}).`,
    );
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new SkinImportError(
      'UNSUPPORTED_FORMAT',
      'The URL returned an HTML webpage instead of a PNG image. Use a direct link to the PNG file.',
    );
  }
  if (contentType.includes('application/json')) {
    throw new SkinImportError(
      'UNSUPPORTED_FORMAT',
      'The URL returned JSON data instead of a PNG skin image.',
    );
  }
  if (contentType.startsWith('image/') && !contentType.includes('png')) {
    const label = contentType.split(';')[0].replace('image/', '').toUpperCase();
    throw new SkinImportError(
      'UNSUPPORTED_FORMAT',
      `Unsupported image format (${label}). Minecraft skins must be PNG files.`,
    );
  }

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLen = Number(contentLengthHeader);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_SKIN_DOWNLOAD_BYTES) {
      throw new SkinImportError(
        'FILE_TOO_LARGE',
        'The remote file is too large to be a Minecraft skin PNG.',
      );
    }
  }

  const blob = await res.blob();
  if (blob.size > MAX_SKIN_DOWNLOAD_BYTES) {
    throw new SkinImportError(
      'FILE_TOO_LARGE',
      'The downloaded file exceeds the maximum size for a Minecraft skin.',
    );
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  validatePngSkinBytes(bytes);

  return blob;
}

/**
 * Moonrise API Provider (Primary)
 * Documentation: https://docs.moonrise.gg/tools/skins/api
 */
export const MoonriseProvider: SkinProvider = {
  name: 'Moonrise API',

  async getProfile(username: string, options?: RemoteImportOptions): Promise<SkinProfile> {
    const cleanUser = validateMinecraftUsername(username);
    const profileUrl = `https://docs.moonrise.gg/api/public/player-skin?edition=java&player=${encodeURIComponent(cleanUser)}`;
    const res = await fetchWithTimeout(profileUrl, 'provider', options);

    if (res.status === 204 || res.status === 404 || res.status === 400) {
      throw new SkinImportError(
        'PROFILE_NOT_FOUND',
        `Minecraft player "${cleanUser}" was not found on Moonrise API.`,
      );
    }
    if (res.status === 429) {
      throw new SkinImportError(
        'PROVIDER_RATE_LIMITED',
        'Moonrise API rate limit reached. Please try again shortly.',
      );
    }
    if (res.status >= 500) {
      throw new SkinImportError(
        'PROVIDER_UNAVAILABLE',
        `Moonrise API is temporarily unavailable (HTTP ${res.status}).`,
      );
    }
    if (!res.ok) {
      throw new SkinImportError(
        'PROVIDER_ERROR',
        `Moonrise profile lookup failed (HTTP ${res.status}).`,
      );
    }

    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new SkinImportError('MALFORMED_RESPONSE', 'Moonrise API returned malformed JSON.');
    }

    if (!json || typeof json !== 'object') {
      throw new SkinImportError('MALFORMED_RESPONSE', 'Moonrise API response is malformed.');
    }

    const rec = json as {
      uuid?: unknown;
      username?: unknown;
      name?: unknown;
      skinUrl?: unknown;
      url?: unknown;
      textureUrl?: unknown;
      model?: unknown;
      edition?: unknown;
    };

    const skinUrlRaw = (rec.skinUrl || rec.url || rec.textureUrl) as string;
    if (!skinUrlRaw || typeof skinUrlRaw !== 'string') {
      throw new SkinImportError('NO_SKIN', `Player "${cleanUser}" has no skin texture on Moonrise API.`);
    }

    const skinUrl = validateSkinUrl(skinUrlRaw).toString();
    const uuid = typeof rec.uuid === 'string' && rec.uuid.trim() ? rec.uuid.trim() : cleanUser;
    const resolvedName =
      typeof rec.username === 'string' && rec.username.trim()
        ? rec.username.trim()
        : typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim()
          : cleanUser;
    const metadataModel: SkinModelType = rec.model === 'slim' ? 'slim' : 'classic';

    return {
      username: resolvedName,
      uuid,
      skinUrl,
      metadataModel,
      providerName: 'Moonrise API',
    };
  },

  async getSkin(username: string, options?: RemoteImportOptions): Promise<Blob> {
    const cleanUser = validateMinecraftUsername(username);
    const textureUrl = `https://docs.moonrise.gg/api/public/player-skin/texture?edition=java&player=${encodeURIComponent(cleanUser)}`;
    return downloadAndValidatePngBlob(textureUrl, options);
  },
};

/**
 * MC-Heads Provider (Secondary Fallback)
 * Documentation: https://mc-heads.net/
 */
export const McHeadsProvider: SkinProvider = {
  name: 'MC-Heads',

  async getProfile(username: string, options?: RemoteImportOptions): Promise<SkinProfile> {
    const cleanUser = validateMinecraftUsername(username);
    const skinUrl = `https://mc-heads.net/skin/${encodeURIComponent(cleanUser)}`;
    // Pre-flight check via getSkin to ensure the player actually exists and returns a valid skin PNG
    await this.getSkin(cleanUser, options);

    return {
      username: cleanUser,
      uuid: cleanUser,
      skinUrl,
      metadataModel: 'classic', // MC-Heads endpoints don't return JSON profile metadata; rely on heuristic/chooser
      providerName: 'MC-Heads',
    };
  },

  async getSkin(username: string, options?: RemoteImportOptions): Promise<Blob> {
    const cleanUser = validateMinecraftUsername(username);
    const skinUrl = `https://mc-heads.net/skin/${encodeURIComponent(cleanUser)}`;
    const blob = await downloadAndValidatePngBlob(skinUrl, options);

    // Guard against MC-Heads returning default/fallback Steve/Alex placeholder PNGs
    if (blob.size < 1000) {
      throw new SkinImportError(
        'PROFILE_NOT_FOUND',
        `Minecraft player "${cleanUser}" was not found on MC-Heads or returned a default skin placeholder.`,
      );
    }
    return blob;
  },
};

const providers: SkinProvider[] = [MoonriseProvider, McHeadsProvider];

/**
 * Multi-provider fallback coordinator for username-based skin lookup.
 */
export async function lookupSkinByUsername(
  rawUsername: string,
  options?: RemoteImportOptions,
): Promise<ImportedSkinPreview> {
  const username = validateMinecraftUsername(rawUsername);
  let lastError: unknown = null;

  for (const provider of providers) {
    try {
      const skinBlob = await provider.getSkin(username, options);
      let metadataModel: SkinModelType = 'classic';
      let uuid = username;
      let canonicalName = username;

      try {
        const profile = await provider.getProfile(username, options);
        metadataModel = profile.metadataModel;
        uuid = profile.uuid;
        canonicalName = profile.username;
      } catch {
        // Fallback if profile endpoint fails or is absent while getSkin succeeded
      }

      const prepare = options?.preparePreviewFn ?? prepareSkinPreviewFromBlob;
      return prepare(skinBlob, {
        name: canonicalName,
        sourceKind: 'username',
        sourceLabel: `Minecraft Account (${provider.name}): ${canonicalName}`,
        sourceDetail: `UUID ${uuid}`,
        metadataModel,
      });
    } catch (err) {
      if (err instanceof SkinImportError && err.code === 'CANCELLED') {
        throw err;
      }
      lastError = err;
    }
  }

  if (lastError instanceof SkinImportError) {
    throw lastError;
  }
  throw new SkinImportError(
    'PROFILE_NOT_FOUND',
    `Minecraft player "${username}" could not be found across any skin provider.`,
  );
}

/**
 * Direct Skin URL import flow (CORS-respecting, strictly validated PNG).
 */
export async function fetchSkinFromDirectUrl(
  rawUrl: string,
  options?: RemoteImportOptions,
): Promise<ImportedSkinPreview> {
  const parsedUrl = validateSkinUrl(rawUrl);
  const blob = await downloadAndValidatePngBlob(parsedUrl.toString(), options);

  const lastSegment = parsedUrl.pathname.split('/').filter(Boolean).pop() || 'url-skin';
  const cleanName =
    lastSegment.replace(/\.png$/i, '').slice(0, 40).trim() || 'URL Skin';

  const prepare = options?.preparePreviewFn ?? prepareSkinPreviewFromBlob;
  return prepare(blob, {
    name: cleanName,
    sourceKind: 'url',
    sourceLabel: `Direct URL: ${parsedUrl.hostname}`,
    sourceDetail: parsedUrl.toString(),
  });
}
