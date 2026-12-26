import type { ExportQuality, ExportSettings, ProcessingMode } from '../types/editor';

export const ZOOM_PHONE_SPEED_WARNING =
  'Long clips and zoom effects make exports slower on phones. Consider trimming to 30 seconds or less.';
export const FAST_COPY_INSTANT_NOTE = 'No re-encode: this export should be near-instant';
export const LONG_CLIP_ZOOM_WARNING_SEC = 15;
export const LONG_CLIP_DURATION_WARNING_SEC = 30;
export const FAST_720P_DURATION_THRESHOLD_SEC = 20;

export interface DeviceExportEstimate {
  benchDurationSec: number;
  benchElapsedMs: number;
  estimatedTotalMs: number;
  label: string;
}

export function getDefaultExportQuality(params: {
  clipDurationSec: number;
  isMobileOrLowMemory: boolean;
}): ExportQuality {
  const { clipDurationSec, isMobileOrLowMemory } = params;
  if (isMobileOrLowMemory) {
    return 'fast-720p';
  }
  if (Number.isFinite(clipDurationSec) && clipDurationSec > FAST_720P_DURATION_THRESHOLD_SEC) {
    return 'fast-720p';
  }
  return 'balanced';
}

export function formatDeviceEstimateLabel(estimatedTotalMs: number): string {
  const totalSec = Math.max(1, estimatedTotalMs / 1000);
  if (totalSec < 45) {
    const secs = Math.max(1, Math.round(totalSec));
    return `About ${secs} ${secs === 1 ? 'second' : 'seconds'} on this device (estimate)`;
  }
  const mins = Math.max(1, Math.round(totalSec / 60));
  return `About ${mins} ${mins === 1 ? 'minute' : 'minutes'} on this device (estimate)`;
}

export function computeDeviceExportEstimate(params: {
  benchDurationSec: number;
  benchElapsedMs: number;
  clipDurationSec: number;
}): DeviceExportEstimate | null {
  const { benchDurationSec, benchElapsedMs, clipDurationSec } = params;
  if (
    !Number.isFinite(benchDurationSec) ||
    !Number.isFinite(benchElapsedMs) ||
    !Number.isFinite(clipDurationSec) ||
    benchDurationSec <= 0 ||
    benchElapsedMs <= 0 ||
    clipDurationSec <= 0
  ) {
    return null;
  }
  const estimatedTotalMs = benchElapsedMs * (clipDurationSec / benchDurationSec);
  return {
    benchDurationSec,
    benchElapsedMs,
    estimatedTotalMs,
    label: formatDeviceEstimateLabel(estimatedTotalMs),
  };
}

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
  mode?: ProcessingMode;
}): boolean {
  const { clipDurationSec, settings, mode } = params;
  if (mode === 'fast-copy') {
    return false;
  }
  if (!Number.isFinite(clipDurationSec)) {
    return false;
  }
  const isReencodeFraming = settings.format === 'gif' || !settings.keepOriginalFraming || mode === 're-encode';
  if (!isReencodeFraming) {
    return false;
  }
  if (clipDurationSec > LONG_CLIP_DURATION_WARNING_SEC) {
    return true;
  }
  const hasAnimatedZoom =
    settings.format !== 'gif' &&
    !settings.keepOriginalFraming &&
    Boolean(settings.zoom.pulseOnPeaks || settings.zoom.slowZoom);
  return hasAnimatedZoom && clipDurationSec >= LONG_CLIP_ZOOM_WARNING_SEC;
}
