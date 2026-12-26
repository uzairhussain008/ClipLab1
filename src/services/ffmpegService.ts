import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { APP_CONFIG, BUNDLED_FONTS } from '../config/appConfig';
import type {
  CaptionConfig,
  CaptionLine,
  CaptionStylePresetId,
  ClipSegment,
  CropKeyframe,
  ExportSettings,
  LogoOverlayConfig,
  OverlayFontId,
  ProcessingMode,
  TextOverlayConfig,
} from '../types/editor';
import { buildAssSubtitles, CAPTION_PRESET_DEFAULTS } from '../utils/captions';
import { mapFfmpegErrorMessage } from '../utils/deviceCheck';
import { computeExportEta } from '../utils/exportProgress';
import { buildFfmpegArgs, getTargetDimensions } from '../utils/ffmpegArgs';

export interface ExportProgressInfo {
  phase: 'loading-core' | 'preparing' | 'encoding' | 'finalizing';
  percent: number;
  message: string;
  mode?: ProcessingMode;
  etaLabel?: string | null;
}

class FfmpegService {
  private instance: FFmpeg | null = null;
  private loadingPromise: Promise<FFmpeg> | null = null;
  private cancelled = false;
  private fontCache = new Map<OverlayFontId, Uint8Array>();
  private currentTask: 'none' | 'benchmark' | 'export' | 'audio' = 'none';
  private benchmarkAborted = false;
  private benchmarkExecActive = false;
  private benchmarkPromise: Promise<unknown> | null = null;

  isLoaded(): boolean {
    return Boolean(this.instance?.loaded);
  }

  async ensureLoaded(onStatus?: (msg: string) => void): Promise<FFmpeg> {
    if (this.instance?.loaded) {
      return this.instance;
    }
    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    this.loadingPromise = (async () => {
      onStatus?.('Loading FFmpeg WebAssembly core from this site...');
      const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
        import('@ffmpeg/ffmpeg'),
        import('@ffmpeg/util'),
      ]);

      const ffmpeg = new FFmpeg();
      const configuredBase = APP_CONFIG.FFMPEG_CORE_BASE_URL || '/ffmpeg';
      const coreBase = /^https?:\/\//i.test(configuredBase)
        ? configuredBase
        : `${window.location.origin}${configuredBase.startsWith('/') ? configuredBase : `/${configuredBase}`}`;
      const coreURL = await toBlobURL(`${coreBase}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${coreBase}/ffmpeg-core.wasm`, 'application/wasm');

      await ffmpeg.load({ coreURL, wasmURL });
      this.instance = ffmpeg;
      return ffmpeg;
    })();

    try {
      return await this.loadingPromise;
    } catch (err) {
      this.loadingPromise = null;
      throw err;
    }
  }

  cancel(): void {
    this.cancelled = true;
    this.benchmarkAborted = true;
    if (this.instance) {
      try {
        this.instance.terminate();
      } catch {
        // ignore termination error
      }
      this.instance = null;
    }
    this.loadingPromise = null;
    this.currentTask = 'none';
    this.benchmarkExecActive = false;
  }

  cancelBenchmark(): void {
    this.benchmarkAborted = true;
    if (this.currentTask === 'benchmark' && this.benchmarkExecActive && this.instance) {
      try {
        this.instance.terminate();
      } catch {
        // ignore termination error
      }
      this.instance = null;
      this.loadingPromise = null;
      this.currentTask = 'none';
      this.benchmarkExecActive = false;
    }
  }

  private async fetchFontBytes(fontId: OverlayFontId): Promise<Uint8Array> {
    const cached = this.fontCache.get(fontId);
    if (cached) return cached.slice();

    const fontMeta = BUNDLED_FONTS[fontId] ?? BUNDLED_FONTS['sans-bold'];
    const resp = await fetch(fontMeta.publicUrl);
    if (!resp.ok) {
      throw new Error(
        `Missing caption font at ${fontMeta.publicUrl}. See README.md for placing open-license TTF fonts in /public/fonts.`
      );
    }
    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      throw new Error(
        `Caption font not found at ${fontMeta.publicUrl}. See README.md to add open-license TTF fonts.`
      );
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    this.fontCache.set(fontId, bytes);
    return bytes.slice();
  }

  private dataUrlToBytes(dataUrl: string): Uint8Array {
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  /**
   * Extracts mono float32 PCM audio for a time range using ffmpeg.wasm.
   * Returns null cleanly if the input video contains no audio stream.
   */
  async extractMonoAudioPcm(params: {
    file: File;
    startTime: number;
    endTime: number;
    sampleRate: number;
    onStatus?: (msg: string) => void;
  }): Promise<Float32Array | null> {
    this.cancelBenchmark();
    if (this.benchmarkPromise) {
      await this.benchmarkPromise.catch(() => {});
    }
    this.cancelled = false;
    this.currentTask = 'audio';
    const { file, startTime, endTime, sampleRate, onStatus } = params;
    const duration = Math.max(0.2, endTime - startTime);

    const ffmpeg = await this.ensureLoaded(onStatus);
    if (this.cancelled) {
      throw new Error('Operation cancelled.');
    }

    const extMatch = file.name.toLowerCase().match(/\.(mp4|mov|webm)$/);
    const inputExt = extMatch ? extMatch[1] : 'mp4';
    const inputFileName = `audio_in.${inputExt}`;
    const pcmFileName = 'audio_out.pcm';
    const logs: string[] = [];
    const onLog = ({ message }: { message: string }) => {
      logs.push(message);
      if (logs.length > 50) logs.shift();
    };

    ffmpeg.on('log', onLog);

    try {
      const { fetchFile } = await import('@ffmpeg/util');
      onStatus?.('Reading video into local FFmpeg memory...');
      await ffmpeg.writeFile(inputFileName, await fetchFile(file));
      if (this.cancelled) throw new Error('Operation cancelled.');

      onStatus?.(`Extracting ${sampleRate / 1000} kHz mono audio locally...`);
      const args = [
        '-ss',
        startTime.toFixed(3),
        '-t',
        duration.toFixed(3),
        '-i',
        inputFileName,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(sampleRate),
        '-f',
        'f32le',
        pcmFileName,
      ];

      const exitCode = await ffmpeg.exec(args);
      if (this.cancelled) throw new Error('Operation cancelled.');

      if (exitCode !== 0) {
        const joined = logs.join('\n').toLowerCase();
        if (
          joined.includes('does not contain any stream') ||
          joined.includes('matches no streams') ||
          joined.includes('output file #0 does not contain any stream')
        ) {
          return null;
        }
        throw new Error(logs.slice(-5).join(' | ') || `Audio extraction failed (${exitCode})`);
      }

      const raw = await ffmpeg.readFile(pcmFileName);
      if (!(raw instanceof Uint8Array) || raw.byteLength < 4) {
        return null;
      }

      const alignedLen = raw.byteLength - (raw.byteLength % 4);
      const copy = raw.slice(0, alignedLen);
      return new Float32Array(copy.buffer);
    } catch (err) {
      if (this.cancelled) throw new Error('Operation cancelled.');
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('terminate')) throw new Error('Operation cancelled.');
      throw err;
    } finally {
      ffmpeg.off('log', onLog);
      if (this.currentTask === 'audio') {
        this.currentTask = 'none';
      }
      if (this.instance?.loaded) {
        for (const tempFile of [inputFileName, pcmFileName]) {
          try {
            await this.instance.deleteFile(tempFile);
          } catch {
            // ignore
          }
        }
      }
    }
  }

  /**
   * Benchmarks a short (~2s) re-encode sample in the same ffmpeg.wasm worker using the
   * user's exact settings. Returns null cleanly if skipped, cancelled, or unsupported.
   */
  async benchmarkReencode(params: {
    file: File;
    segment: ClipSegment;
    settings: ExportSettings;
    textOverlay: TextOverlayConfig;
    logoOverlay: LogoOverlayConfig;
    captions?: {
      config: CaptionConfig;
      lines: CaptionLine[];
      resolvedStyleMap?: Record<string, CaptionStylePresetId>;
    };
    cropPath?: CropKeyframe[];
    peakTimes?: number[];
    hasAudio: boolean;
  }): Promise<{ benchDurationSec: number; benchElapsedMs: number; clipDurationSec: number } | null> {
    if (this.currentTask !== 'none') {
      return null;
    }

    const run = async (): Promise<{
      benchDurationSec: number;
      benchElapsedMs: number;
      clipDurationSec: number;
    } | null> => {
      const {
        file,
        segment,
        settings,
        textOverlay,
        logoOverlay,
        captions,
        cropPath = [],
        peakTimes = [],
        hasAudio,
      } = params;

      const clipDurationSec = Math.max(0.2, segment.endTime - segment.startTime);
      const benchDurationSec = Math.min(2, clipDurationSec);
      const benchSegment: ClipSegment = {
        ...segment,
        endTime: Number((segment.startTime + benchDurationSec).toFixed(3)),
      };

      const hasCaptions = Boolean(
        captions?.config.enabled && captions.lines.length > 0 && settings.format !== 'gif'
      );

      const extMatch = file.name.toLowerCase().match(/\.(mp4|mov|webm)$/);
      const inputExt = extMatch ? extMatch[1] : 'mp4';
      const inputFileName = `bench_in.${inputExt}`;
      const outputExt = settings.format === 'gif' ? 'gif' : 'mp4';
      const outputFileName = `bench_out.${outputExt}`;
      const logoFileName = 'bench_logo.png';
      const assFileName = 'bench_captions.ass';

      const previewArgs = buildFfmpegArgs({
        inputFileName,
        outputFileName,
        segment: benchSegment,
        settings,
        textOverlay,
        logoOverlay,
        captions:
          hasCaptions && captions
            ? {
                config: captions.config,
                lines: captions.lines,
                resolvedStyleMap: captions.resolvedStyleMap,
              }
            : undefined,
        cropPath,
        peakTimes,
        hasAudio,
      });

      if (previewArgs.mode !== 're-encode') {
        return null;
      }

      this.benchmarkAborted = false;
      this.currentTask = 'benchmark';
      this.benchmarkExecActive = false;

      let ffmpeg: FFmpeg | null = null;
      const logs: string[] = [];
      const onLog = ({ message }: { message: string }) => {
        logs.push(message);
        if (logs.length > 60) logs.shift();
      };

      try {
        ffmpeg = await this.ensureLoaded();
        if (this.benchmarkAborted || this.currentTask !== 'benchmark') return null;

        ffmpeg.on('log', onLog);

        const { fetchFile } = await import('@ffmpeg/util');
        const fileBytes = await fetchFile(file);
        if (this.benchmarkAborted || this.currentTask !== 'benchmark') return null;

        await ffmpeg.writeFile(inputFileName, fileBytes);
        if (this.benchmarkAborted || this.currentTask !== 'benchmark') return null;

        const needsTextFont =
          textOverlay.enabled && textOverlay.text.trim().length > 0 && settings.format !== 'gif';

        if (needsTextFont || hasCaptions) {
          try {
            await ffmpeg.createDir('/fonts');
          } catch {
            // directory already exists
          }
          if (needsTextFont) {
            const hookFontBytes = await this.fetchFontBytes(textOverlay.font);
            await ffmpeg.writeFile('/fonts/caption.ttf', hookFontBytes.slice());
          }
          if (hasCaptions && captions) {
            const neededFontIds = new Set<OverlayFontId>([captions.config.font]);
            const defPresetMeta = CAPTION_PRESET_DEFAULTS[captions.config.preset];
            if (defPresetMeta) neededFontIds.add(defPresetMeta.font);
            for (const line of captions.lines) {
              const pId =
                line.styleOverride ??
                captions.resolvedStyleMap?.[line.id] ??
                captions.config.preset;
              const pMeta = CAPTION_PRESET_DEFAULTS[pId];
              if (pMeta) neededFontIds.add(pMeta.font);
            }
            let primaryCapBytes: Uint8Array | null = null;
            for (const fid of neededFontIds) {
              const fontMeta = BUNDLED_FONTS[fid];
              if (!fontMeta) continue;
              const bytes = await this.fetchFontBytes(fid);
              await ffmpeg.writeFile(`/fonts/${fontMeta.assFamily}.ttf`, bytes.slice());
              if (fid === captions.config.font || !primaryCapBytes) {
                primaryCapBytes = bytes;
              }
            }
            if (!needsTextFont && primaryCapBytes) {
              await ffmpeg.writeFile('/fonts/caption.ttf', primaryCapBytes.slice());
            }
            const { width: targetW, height: targetH } = getTargetDimensions(
              settings.aspect,
              settings.quality
            );
            const assContent = buildAssSubtitles(
              captions.lines,
              captions.config,
              benchSegment.startTime,
              benchSegment.endTime,
              settings.speed,
              targetW,
              targetH,
              captions.resolvedStyleMap
            );
            await ffmpeg.writeFile(assFileName, new TextEncoder().encode(assContent));
          }
        }

        if (logoOverlay.enabled && logoOverlay.dataUrl && settings.format !== 'gif') {
          await ffmpeg.writeFile(logoFileName, this.dataUrlToBytes(logoOverlay.dataUrl));
        }

        if (this.benchmarkAborted || this.currentTask !== 'benchmark') return null;

        const runSample = async (assumeAudio: boolean) => {
          const { args } = buildFfmpegArgs({
            inputFileName,
            outputFileName,
            segment: benchSegment,
            settings,
            textOverlay,
            logoOverlay,
            captions:
              hasCaptions && captions
                ? {
                    config: captions.config,
                    lines: captions.lines,
                    resolvedStyleMap: captions.resolvedStyleMap,
                    assVirtualPath: assFileName,
                  }
                : undefined,
            cropPath,
            peakTimes,
            hasAudio: assumeAudio,
            fontVirtualPath: '/fonts/caption.ttf',
            logoVirtualPath: logoFileName,
          });
          const t0 = performance.now();
          this.benchmarkExecActive = true;
          const code = await ffmpeg!.exec(args);
          this.benchmarkExecActive = false;
          return { code, elapsedMs: performance.now() - t0 };
        };

        let sample = await runSample(hasAudio);
        if (this.benchmarkAborted) return null;

        if (sample.code !== 0 && hasAudio) {
          const joined = logs.join('\n').toLowerCase();
          if (joined.includes('matches no streams') || joined.includes('stream specifier')) {
            logs.length = 0;
            sample = await runSample(false);
          }
        }

        if (this.benchmarkAborted || sample.code !== 0 || sample.elapsedMs <= 0) {
          return null;
        }

        return {
          benchDurationSec,
          benchElapsedMs: sample.elapsedMs,
          clipDurationSec,
        };
      } catch {
        return null;
      } finally {
        this.benchmarkExecActive = false;
        if (ffmpeg) {
          ffmpeg.off('log', onLog);
        }
        if (this.currentTask === 'benchmark') {
          this.currentTask = 'none';
        }
        if (this.instance?.loaded) {
          for (const tempFile of [inputFileName, outputFileName, logoFileName, assFileName]) {
            try {
              await this.instance.deleteFile(tempFile);
            } catch {
              // ignore
            }
          }
        }
      }
    };

    const p = run();
    this.benchmarkPromise = p;
    try {
      return await p;
    } finally {
      if (this.benchmarkPromise === p) {
        this.benchmarkPromise = null;
      }
    }
  }

  async exportClip(params: {
    file: File;
    segment: ClipSegment;
    settings: ExportSettings;
    textOverlay: TextOverlayConfig;
    logoOverlay: LogoOverlayConfig;
    captions?: {
      config: CaptionConfig;
      lines: CaptionLine[];
      resolvedStyleMap?: Record<string, CaptionStylePresetId>;
    };
    cropPath?: CropKeyframe[];
    peakTimes?: number[];
    hasAudio: boolean;
    onProgress: (info: ExportProgressInfo) => void;
  }): Promise<{ blob: Blob; extension: 'mp4' | 'webm' | 'gif'; usedDrawtextFallback?: boolean }> {
    this.cancelBenchmark();
    if (this.benchmarkPromise) {
      await this.benchmarkPromise.catch(() => {});
    }
    this.cancelled = false;
    this.currentTask = 'export';
    const {
      file,
      segment,
      settings,
      textOverlay,
      logoOverlay,
      captions,
      cropPath = [],
      peakTimes = [],
      hasAudio,
      onProgress,
    } = params;

    onProgress({
      phase: 'loading-core',
      percent: 5,
      message: 'Initializing local FFmpeg core...',
    });

    const ffmpeg = await this.ensureLoaded((msg) => {
      onProgress({ phase: 'loading-core', percent: 8, message: msg });
    });

    if (this.cancelled) {
      throw new Error('Export cancelled.');
    }

    onProgress({
      phase: 'preparing',
      percent: 15,
      message: 'Staging video into browser memory...',
    });

    const extMatch = file.name.toLowerCase().match(/\.(mp4|mov|webm)$/);
    const inputExt = extMatch ? extMatch[1] : 'mp4';
    const inputFileName = `input.${inputExt}`;

    const hasCaptions = Boolean(
      captions?.config.enabled && captions.lines.length > 0 && settings.format !== 'gif'
    );

    const previewArgs = buildFfmpegArgs({
      inputFileName,
      outputFileName: 'temp.mp4',
      segment,
      settings,
      textOverlay,
      logoOverlay,
      captions:
        hasCaptions && captions
          ? {
              config: captions.config,
              lines: captions.lines,
              resolvedStyleMap: captions.resolvedStyleMap,
            }
          : undefined,
      cropPath,
      peakTimes,
      hasAudio,
    });

    const outputExt: 'mp4' | 'webm' | 'gif' =
      settings.format === 'gif'
        ? 'gif'
        : previewArgs.mode === 'fast-copy' && inputExt === 'webm'
          ? 'webm'
          : 'mp4';
    const outputFileName = `output.${outputExt}`;
    const logoFileName = 'logo.png';
    const assFileName = 'captions.ass';

    let activeMode: ProcessingMode = previewArgs.mode;
    let encodingStartedAtMs = 0;

    const logs: string[] = [];
    const onLog = ({ message }: { message: string }) => {
      logs.push(message);
      if (logs.length > 100) logs.shift();
    };
    const onFfmpegProgress = ({ progress }: { progress: number }) => {
      if (this.cancelled) return;
      const clamped = Math.max(0, Math.min(1, progress));
      const pct = Math.min(95, Math.max(20, Math.round(20 + clamped * 75)));
      const elapsedMs = encodingStartedAtMs > 0 ? Date.now() - encodingStartedAtMs : 0;
      const etaLabel = computeExportEta({
        encodeProgress: clamped,
        elapsedMs,
        mode: activeMode,
      });
      onProgress({
        phase: 'encoding',
        percent: pct,
        message: `Processing clip (${pct}%)...`,
        mode: activeMode,
        etaLabel,
      });
    };

    ffmpeg.on('log', onLog);
    ffmpeg.on('progress', onFfmpegProgress);

    let usedDrawtextFallback = false;

    try {
      const { fetchFile } = await import('@ffmpeg/util');
      await ffmpeg.writeFile(inputFileName, await fetchFile(file));

      const needsTextFont =
        textOverlay.enabled && textOverlay.text.trim().length > 0 && settings.format !== 'gif';

      if (needsTextFont || hasCaptions) {
        try {
          await ffmpeg.createDir('/fonts');
        } catch {
          // directory already exists
        }
        if (needsTextFont) {
          const hookFontBytes = await this.fetchFontBytes(textOverlay.font);
          await ffmpeg.writeFile('/fonts/caption.ttf', hookFontBytes.slice());
        }
        if (hasCaptions && captions) {
          const neededFontIds = new Set<OverlayFontId>([captions.config.font]);
          const defPresetMeta = CAPTION_PRESET_DEFAULTS[captions.config.preset];
          if (defPresetMeta) neededFontIds.add(defPresetMeta.font);
          for (const line of captions.lines) {
            const pId =
              line.styleOverride ??
              captions.resolvedStyleMap?.[line.id] ??
              captions.config.preset;
            const pMeta = CAPTION_PRESET_DEFAULTS[pId];
            if (pMeta) neededFontIds.add(pMeta.font);
          }

          let primaryCapBytes: Uint8Array | null = null;
          for (const fid of neededFontIds) {
            const fontMeta = BUNDLED_FONTS[fid];
            if (!fontMeta) continue;
            const bytes = await this.fetchFontBytes(fid);
            await ffmpeg.writeFile(`/fonts/${fontMeta.assFamily}.ttf`, bytes.slice());
            if (fid === captions.config.font || !primaryCapBytes) {
              primaryCapBytes = bytes;
            }
          }
          if (!needsTextFont && primaryCapBytes) {
            await ffmpeg.writeFile('/fonts/caption.ttf', primaryCapBytes.slice());
          }

          const { width: targetW, height: targetH } = getTargetDimensions(
            settings.aspect,
            settings.quality
          );
          const assContent = buildAssSubtitles(
            captions.lines,
            captions.config,
            segment.startTime,
            segment.endTime,
            settings.speed,
            targetW,
            targetH,
            captions.resolvedStyleMap
          );
          await ffmpeg.writeFile(assFileName, new TextEncoder().encode(assContent));
        }
      }

      if (logoOverlay.enabled && logoOverlay.dataUrl && settings.format !== 'gif') {
        await ffmpeg.writeFile(logoFileName, this.dataUrlToBytes(logoOverlay.dataUrl));
      }

      const runOnce = async (assumeAudio: boolean, useDrawtextForCaptions: boolean) => {
        const { mode, args } = buildFfmpegArgs({
          inputFileName,
          outputFileName,
          segment,
          settings,
          textOverlay,
          logoOverlay,
          captions:
            hasCaptions && captions
              ? {
                  config: captions.config,
                  lines: captions.lines,
                  resolvedStyleMap: captions.resolvedStyleMap,
                  assVirtualPath: assFileName,
                  useDrawtextFallback: useDrawtextForCaptions,
                }
              : undefined,
          cropPath,
          peakTimes,
          hasAudio: assumeAudio,
          fontVirtualPath: '/fonts/caption.ttf',
          logoVirtualPath: logoFileName,
        });

        activeMode = mode;
        encodingStartedAtMs = Date.now();
        onProgress({
          phase: 'encoding',
          percent: 20,
          message:
            mode === 'fast-copy'
              ? 'Trimming in Fast Copy mode...'
              : 'Re-encoding clip (H.264 + AAC veryfast)...',
          mode,
          etaLabel: mode === 're-encode' ? 'Calculating time remaining...' : null,
        });

        const exitCode = await ffmpeg.exec(args);
        if (this.cancelled) {
          throw new Error('Export cancelled.');
        }
        return exitCode;
      };

      let assumedAudio = hasAudio;
      let exitCode = await runOnce(assumedAudio, false);

      // Fallback 1: source video actually has no audio stream
      if (exitCode !== 0 && assumedAudio) {
        const joined = logs.join('\n').toLowerCase();
        if (joined.includes('matches no streams') || joined.includes('stream specifier')) {
          logs.length = 0;
          assumedAudio = false;
          exitCode = await runOnce(false, false);
        }
      }

      // Fallback 2: if ASS filter fails, retry with drawtext fallback
      if (exitCode !== 0 && hasCaptions) {
        logs.length = 0;
        usedDrawtextFallback = true;
        exitCode = await runOnce(assumedAudio, true);
      }

      if (exitCode !== 0) {
        const tail = logs.slice(-6).join(' | ');
        throw new Error(tail || `FFmpeg exited with code ${exitCode}`);
      }

      onProgress({
        phase: 'finalizing',
        percent: 98,
        message: 'Packaging output file...',
        mode: activeMode,
        etaLabel: null,
      });

      const outData = await ffmpeg.readFile(outputFileName);
      const uint8 = outData instanceof Uint8Array ? outData : new TextEncoder().encode(String(outData));
      const arrayBuffer = uint8.slice().buffer;
      const mime =
        outputExt === 'gif'
          ? 'image/gif'
          : outputExt === 'webm'
            ? 'video/webm'
            : 'video/mp4';
      const blob = new Blob([arrayBuffer], { type: mime });

      return { blob, extension: outputExt, usedDrawtextFallback };
    } catch (err) {
      if (this.cancelled) {
        throw new Error('Export cancelled.');
      }
      throw new Error(mapFfmpegErrorMessage(err));
    } finally {
      ffmpeg.off('log', onLog);
      ffmpeg.off('progress', onFfmpegProgress);
      if (this.currentTask === 'export') {
        this.currentTask = 'none';
      }
      if (this.instance?.loaded) {
        for (const tempFile of [inputFileName, outputFileName, logoFileName, assFileName]) {
          try {
            await this.instance.deleteFile(tempFile);
          } catch {
            // ignore missing file
          }
        }
      }
    }
  }
}

export const ffmpegService = new FfmpegService();
