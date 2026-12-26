import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAttemptAutoSampleOnLoad,
  classifySampleGenerationFailure,
  createInitialSampleFallbackState,
  getSampleFallbackMessage,
  isSampleFilePlayable,
  resolveSampleAutoSkipState,
  resolveSampleFailureState,
} from './sampleFallback';

test('isSampleFilePlayable rejects empty or zero-byte recorded clips', () => {
  assert.equal(isSampleFilePlayable(null), false);
  assert.equal(isSampleFilePlayable(undefined), false);
  assert.equal(isSampleFilePlayable({ size: 0 }), false);
  assert.equal(isSampleFilePlayable({ size: Number.NaN }), false);
  assert.equal(isSampleFilePlayable({ size: 1024 }), true);
});

test('canAttemptAutoSampleOnLoad blocks automatic recording without user gesture or MediaRecorder', () => {
  assert.equal(canAttemptAutoSampleOnLoad({ hasUserActivation: false, hasMediaRecorder: true }), false);
  assert.equal(canAttemptAutoSampleOnLoad({ hasUserActivation: true, hasMediaRecorder: false }), false);
  assert.equal(canAttemptAutoSampleOnLoad({ hasUserActivation: true, hasMediaRecorder: true }), true);
  assert.equal(canAttemptAutoSampleOnLoad({ hasUserActivation: undefined, hasMediaRecorder: true }), true);
});

test('classifySampleGenerationFailure categorizes blocked AudioContext, empty blobs, and MediaRecorder gaps cleanly', () => {
  assert.equal(
    classifySampleGenerationFailure(new Error('NotAllowedError: AudioContext was not allowed to start')),
    'autoplay-blocked'
  );
  assert.equal(
    classifySampleGenerationFailure(new Error('Recorded sample clip was empty. Please try uploading a local video.')),
    'empty-clip'
  );
  assert.equal(
    classifySampleGenerationFailure(new Error('MediaRecorder is unavailable in this browser.')),
    'recorder-unavailable'
  );
  assert.equal(classifySampleGenerationFailure(new Error('unexpected failure')), 'generation-failed');
});

test('sample fallback transitions never expose raw technical errors and guide the user to Load sample clip + Retry', () => {
  const initial = createInitialSampleFallbackState('arcade-shapes');
  assert.equal(initial.status, 'idle');
  assert.equal(initial.userMessage, null);

  const autoSkipped = resolveSampleAutoSkipState('arcade-shapes', 'autoplay-blocked', 'Action Follow');
  assert.equal(autoSkipped.status, 'manual-fallback');
  assert.equal(autoSkipped.sceneId, 'arcade-shapes');
  assert.equal(autoSkipped.attemptCount, 0);
  assert.match(autoSkipped.userMessage ?? '', /Action Follow Look settings are ready/);
  assert.match(autoSkipped.userMessage ?? '', /Load sample clip/);
  assert.doesNotMatch(autoSkipped.userMessage ?? '', /NotAllowedError|AudioContext|MediaRecorder/i);

  const firstFailure = resolveSampleFailureState(
    initial,
    new Error('Recorded sample clip was empty. Please try uploading a local video.'),
    'night-city',
    'Blur Fill Classic'
  );
  assert.equal(firstFailure.status, 'manual-fallback');
  assert.equal(firstFailure.reason, 'empty-clip');
  assert.equal(firstFailure.attemptCount, 1);
  assert.match(firstFailure.userMessage ?? '', /Blur Fill Classic Look settings are ready/);
  assert.match(firstFailure.userMessage ?? '', /Load sample clip or Retry/);
  assert.doesNotMatch(firstFailure.userMessage ?? '', /Recorded sample clip was empty/i);

  const secondFailure = resolveSampleFailureState(
    firstFailure,
    new Error('MediaRecorder stream failed'),
    'night-city',
    'Blur Fill Classic'
  );
  assert.equal(secondFailure.attemptCount, 2);
  assert.match(secondFailure.userMessage ?? '', /Retry/);
  assert.doesNotMatch(
    getSampleFallbackMessage('recorder-unavailable'),
    /MediaRecorder|NotAllowedError|blob\.size/i
  );
});
