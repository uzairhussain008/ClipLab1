import type { ExportSettings, ProcessingMode } from '../types/editor';

export const ZOOM_PHONE_SPEED_WARNING = 'Zoom effects make export slower on phones.';
export const LONG_CLIP_ZOOM_WARNING_SEC = 15;

export function formatRemainingSeconds(totalSeconds: number): string {
  const secs = Math.max(1, Math.ceil(totalSeconds));
  if (secs < 60) {
    return `~${secs}s remaining`;
  }
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return remSecs > 0 ? `~${mins}m ${remSecs}s remaining` : `~${mins}m remaining`;
}

export function computeExportEta(params: {
  encodeProgress: number;
  elapsedMs: number;
  mode: ProcessingMode;
}): string | null {
  const { encodeProgress, elapsedMs, mode } = params;
  if (mode !== 're-encode') {
    return null;
  }
  if (!Number.isFinite(encodeProgress) || !Number.isFinite(elapsedMs)) {
    return 'Calculating time remaining...';
  }
  const ratio = Math.max(0, Math.min(1, encodeProgress));
  if (elapsedMs < 2000 || ratio < 0.03) {
    return 'Calculating time remaining...';
  }
  if (ratio >= 0.99) {
    return 'Almost done...';
  }
  const remainingMs = Math.max(0, (elapsedMs / ratio) * (1 - ratio));
  const remainingSec = remainingMs / 1000;
  if (remainingSec <= 1) {
    return 'Almost done...';
  }
  return formatRemainingSeconds(remainingSec);
}

export function shouldWarnZoomSlowOnPhones(params: {
  clipDurationSec: number;
  settings: ExportSettings;
}): boolean {
  const { clipDurationSec, settings } = params;
  if (settings.format === 'gif' || settings.keepOriginalFraming) {
    return false;
  }
  const hasAnimatedZoom = Boolean(settings.zoom.pulseOnPeaks || settings.zoom.slowZoom);
  if (!hasAnimatedZoom) {
    return false;
  }
  return Number.isFinite(clipDurationSec) && clipDurationSec >= LONG_CLIP_ZOOM_WARNING_SEC;
}
