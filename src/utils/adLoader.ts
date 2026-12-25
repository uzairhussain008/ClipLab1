export type AdPlacement = 'sidebar' | 'below-editor' | 'footer';

export const APPROVED_AD_PLACEMENTS: readonly AdPlacement[] = [
  'sidebar',
  'below-editor',
  'footer',
] as const;

export const ALLOWED_AD_NETWORK = 'adsterra' as const;

export interface CanLoadAdsInput {
  adsEnabled: boolean;
  network: string;
  publisherId: string;
  scriptHost: string;
  slotKey: string;
  consent: 'pending' | 'accepted' | 'essential';
  isProcessing: boolean;
  placement: string;
}

const loadedSlotKeys = new Set<string>();

export function isApprovedAdPlacement(placement: string): placement is AdPlacement {
  return (APPROVED_AD_PLACEMENTS as readonly string[]).includes(placement);
}

export function isValidAdScriptHost(rawHost: string): boolean {
  const trimmed = rawHost.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.search || parsed.hash) return false;
    const lowerHost = parsed.hostname.toLowerCase();
    if (!lowerHost || !lowerHost.includes('.')) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidAdToken(rawToken: string): boolean {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 2) return false;
  const lower = trimmed.toLowerCase();
  if (lower === 'placeholder' || lower === 'none') return false;
  return /^[a-zA-Z0-9_-]+$/.test(trimmed);
}

/**
 * Strict gate controlling whether any Adsterra banner/native ad script may load.
 * Requires explicit opt-in flag, Adsterra network, non-empty owner credentials,
 * accepted consent, idle tool state (not processing), and an approved slot placement.
 */
export function canLoadAds(input: CanLoadAdsInput): boolean {
  if (!input.adsEnabled) return false;
  if (input.network.trim().toLowerCase() !== ALLOWED_AD_NETWORK) return false;
  if (input.consent !== 'accepted') return false;
  if (input.isProcessing) return false;
  if (!isApprovedAdPlacement(input.placement)) return false;
  if (!isValidAdToken(input.publisherId)) return false;
  if (!isValidAdToken(input.slotKey)) return false;
  if (!isValidAdScriptHost(input.scriptHost)) return false;
  return true;
}

export function buildAdsterraBannerScriptUrl(scriptHost: string, slotKey: string): string | null {
  if (!isValidAdScriptHost(scriptHost) || !isValidAdToken(slotKey)) return null;
  const cleanHost = scriptHost.trim().replace(/\/+$/, '');
  return `${cleanHost}/${encodeURIComponent(slotKey.trim())}/invoke.js`;
}

/**
 * Schedules a callback strictly after window "load" AND a browser idle slice
 * (requestIdleCallback with a setTimeout fallback). Returns a cancel function.
 */
export function scheduleAfterLoadAndIdle(
  callback: () => void,
  timeoutMs = 1200
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let cancelled = false;
  let idleId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let loadHandler: (() => void) | null = null;

  const runWhenIdle = () => {
    if (cancelled) return;
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(
        () => {
          if (!cancelled) callback();
        },
        { timeout: timeoutMs }
      );
    } else {
      timerId = setTimeout(() => {
        if (!cancelled) callback();
      }, timeoutMs);
    }
  };

  if (document.readyState === 'complete') {
    runWhenIdle();
  } else {
    loadHandler = () => {
      runWhenIdle();
    };
    window.addEventListener('load', loadHandler, { once: true });
  }

  return () => {
    cancelled = true;
    if (loadHandler) {
      window.removeEventListener('load', loadHandler);
    }
    const win = window as unknown as {
      cancelIdleCallback?: (id: number) => void;
    };
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
    }
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  };
}

export interface InjectBannerOptions {
  container: HTMLElement;
  placement: AdPlacement;
  scriptHost: string;
  slotKey: string;
  onError?: () => void;
}

/**
 * Single Adsterra banner/native script injector.
 * Guards against duplicate injection per slot and isolates load failures so blocked
 * ads never disrupt video upload, processing, or download flows.
 */
export function injectAdsterraBannerOnce(opts: InjectBannerOptions): boolean {
  const { container, placement, scriptHost, slotKey, onError } = opts;
  const dedupeKey = `${placement}:${slotKey}`;
  if (loadedSlotKeys.has(dedupeKey) || container.dataset.adsterraLoaded === 'true') {
    return false;
  }

  const scriptUrl = buildAdsterraBannerScriptUrl(scriptHost, slotKey);
  if (!scriptUrl) return false;

  try {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.type = 'text/javascript';
    script.referrerPolicy = 'no-referrer-when-downgrade';
    script.dataset.adNetwork = ALLOWED_AD_NETWORK;
    script.dataset.adFormat = 'banner';
    script.dataset.adPlacement = placement;
    script.onerror = () => {
      loadedSlotKeys.delete(dedupeKey);
      container.dataset.adsterraLoaded = 'error';
      onError?.();
    };

    loadedSlotKeys.add(dedupeKey);
    container.dataset.adsterraLoaded = 'true';
    container.appendChild(script);
    return true;
  } catch {
    loadedSlotKeys.delete(dedupeKey);
    container.dataset.adsterraLoaded = 'error';
    onError?.();
    return false;
  }
}
