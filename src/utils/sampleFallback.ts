import type { SampleSceneId } from './sampleScenes';

export type SampleFailureReason =
  | 'none'
  | 'autoplay-blocked'
  | 'empty-clip'
  | 'recorder-unavailable'
  | 'generation-failed';

export type SampleFallbackStatus = 'idle' | 'generating' | 'ready' | 'manual-fallback';

export interface SampleClipFallbackState {
  status: SampleFallbackStatus;
  sceneId: SampleSceneId;
  reason: SampleFailureReason;
  attemptCount: number;
  userMessage: string | null;
}

export function createInitialSampleFallbackState(
  sceneId: SampleSceneId = 'night-city'
): SampleClipFallbackState {
  return {
    status: 'idle',
    sceneId,
    reason: 'none',
    attemptCount: 0,
    userMessage: null,
  };
}

export function isSampleFilePlayable(file: { size: number } | null | undefined): boolean {
  return Boolean(file && Number.isFinite(file.size) && file.size > 0);
}

export function classifySampleGenerationFailure(error?: unknown): SampleFailureReason {
  const raw =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';

  if (!raw.trim()) {
    return 'generation-failed';
  }
  if (/notallowederror|audiocontext|autoplay|user gesture|user activation/i.test(raw)) {
    return 'autoplay-blocked';
  }
  if (/mediarecorder is unavailable|capturestream|canvas 2d context is unavailable/i.test(raw)) {
    return 'recorder-unavailable';
  }
  if (/empty|size\s*===?\s*0|no frames/i.test(raw)) {
    return 'empty-clip';
  }
  return 'generation-failed';
}

export function canAttemptAutoSampleOnLoad(env: {
  hasUserActivation?: boolean;
  hasMediaRecorder?: boolean;
}): boolean {
  if (env.hasMediaRecorder === false) {
    return false;
  }
  if (env.hasUserActivation === false) {
    return false;
  }
  return true;
}

export function getSampleFallbackMessage(
  reason: SampleFailureReason,
  options?: { templateName?: string | null; attemptCount?: number }
): string {
  const templatePrefix = options?.templateName
    ? `${options.templateName} Look settings are ready. `
    : '';
  const attempts = options?.attemptCount ?? 0;

  if (reason === 'recorder-unavailable') {
    return `${templatePrefix}Automatic sample recording is limited in this browser. Click Load sample clip to try again, or upload a local MP4, MOV, or WebM file.`;
  }

  if (attempts >= 2) {
    return `${templatePrefix}Your browser still blocked or returned an empty sample recording. Click Retry to try again, or load one of your own video files.`;
  }

  if (reason === 'autoplay-blocked') {
    return `${templatePrefix}Click Load sample clip below to generate the sample scene in your browser, or choose your own video file.`;
  }

  if (reason === 'empty-clip') {
    return `${templatePrefix}The sample scene did not finish recording automatically. Click Load sample clip or Retry to generate it now, or choose your own video file.`;
  }

  return `${templatePrefix}Could not generate the sample scene automatically. Click Load sample clip or Retry below, or choose your own video file.`;
}

export function resolveSampleAutoSkipState(
  sceneId: SampleSceneId,
  reason: SampleFailureReason,
  templateName?: string | null
): SampleClipFallbackState {
  return {
    status: 'manual-fallback',
    sceneId,
    reason,
    attemptCount: 0,
    userMessage: getSampleFallbackMessage(reason, { templateName, attemptCount: 0 }),
  };
}

export function resolveSampleFailureState(
  prev: SampleClipFallbackState,
  error: unknown,
  sceneId: SampleSceneId,
  templateName?: string | null
): SampleClipFallbackState {
  const reason = classifySampleGenerationFailure(error);
  const attemptCount = prev.attemptCount + 1;
  return {
    status: 'manual-fallback',
    sceneId,
    reason,
    attemptCount,
    userMessage: getSampleFallbackMessage(reason, { templateName, attemptCount }),
  };
}
