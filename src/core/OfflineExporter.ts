import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  ExportConfig,
  ExportFps,
  ExportProgress,
  ExportRenderTarget,
  ExportResolution,
  ExportResult,
} from './types.ts';

export const DEFAULT_BITRATES: Record<
  ExportResolution,
  Record<ExportFps, number>
> = {
  '1080p': {
    60: 14_000_000,
    30: 10_000_000,
  },
  '720p': {
    60: 8_000_000,
    30: 5_500_000,
  },
};

export function getDefaultBitrate(width: number, fps: ExportFps): number {
  const res: ExportResolution = width >= 1000 ? '1080p' : '720p';
  return DEFAULT_BITRATES[res][fps];
}

export interface SupportedVideoConfig {
  config: VideoEncoderConfig;
  codec: string;
}

const H264_CODEC_CANDIDATES = [
  'avc1.64002A', // High Profile Level 4.2 (SPEC default)
  'avc1.640032', // High Profile Level 5.0
  'avc1.640033', // High Profile Level 5.1
  'avc1.4D002A', // Main Profile Level 4.2
  'avc1.4D0032', // Main Profile Level 5.0
  'avc1.42E02A', // Constrained Baseline Level 4.2
  'avc1.42E032', // Constrained Baseline Level 5.0
  'avc1.42002A', // Baseline Level 4.2
] as const;

const HW_PREFERENCES: readonly HardwareAcceleration[] = [
  'prefer-hardware',
  'no-preference',
  'prefer-software',
];

export async function selectSupportedVideoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  latencyMode: LatencyMode = 'quality',
): Promise<SupportedVideoConfig> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    throw new Error(
      'WebCodecs API (VideoEncoder / VideoFrame) is unavailable in this browser.',
    );
  }

  for (const hardwareAcceleration of HW_PREFERENCES) {
    for (const codec of H264_CODEC_CANDIDATES) {
      const baseConfig: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        avc: { format: 'avc' },
      };

      for (const candidate of [
        { ...baseConfig, bitrateMode: 'variable' as const, latencyMode },
        { ...baseConfig, latencyMode },
        { ...baseConfig, bitrateMode: 'variable' as const },
        baseConfig,
      ]) {
        try {
          const support = await VideoEncoder.isConfigSupported(candidate);
          if (support.supported && support.config) {
            return {
              config: support.config,
              codec: support.config.codec,
            };
          }
        } catch {
          // Probe next candidate
        }
      }
    }
  }

  throw new Error(
    `No supported H.264 WebCodecs encoder configuration found for ${width}x${height} @ ${fps}fps.`,
  );
}

function waitForDequeueOrTick(encoder: VideoEncoder): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      encoder.removeEventListener('dequeue', onDequeue);
      clearTimeout(timerId);
      resolve();
    };
    const onDequeue = (): void => finish();
    encoder.addEventListener('dequeue', onDequeue);
    const timerId = window.setTimeout(finish, 16);
  });
}

function yieldToMainThread(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

export class OfflineExporter {
  public async exportLoop(
    renderTarget: ExportRenderTarget,
    config: ExportConfig,
    options?: {
      onProgress?: (progress: ExportProgress) => void;
      signal?: AbortSignal;
    },
  ): Promise<ExportResult> {
    const { width, height, fps, durationSec, repeatCount } = config;
    const onProgress = options?.onProgress;
    const signal = options?.signal;

    if (width % 2 !== 0 || height % 2 !== 0) {
      throw new Error(
        `H.264 encoding requires even dimensions; received ${width}x${height}.`,
      );
    }
    if (repeatCount < 1 || !Number.isInteger(repeatCount)) {
      throw new Error(`repeatCount must be a positive integer; received ${repeatCount}.`);
    }
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const bitrate = config.bitrate ?? getDefaultBitrate(width, fps);
    const baseFrames = Math.round(durationSec * fps);
    const totalFrames = baseFrames * repeatCount;
    const startMs = performance.now();

    onProgress?.({
      phase: 'preparing',
      currentFrame: 0,
      totalFrames,
      percent: 0,
      elapsedMs: 0,
      estimatedRemainingMs: 0,
      encodeQueueSize: 0,
      codec: 'probing...',
    });

    const latencyMode: LatencyMode =
      config.qualityPreset === 'fast' ? 'realtime' : 'quality';

    const { config: encoderConfig, codec } = await selectSupportedVideoConfig(
      width,
      height,
      fps,
      bitrate,
      latencyMode,
    );

    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
        frameRate: fps,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'strict',
    });

    let encoderError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });

    encoder.configure(encoderConfig);
    await renderTarget.beginExportSession(width, height, config.qualityPreset);

    try {
      for (let i = 0; i < totalFrames; i++) {
        if (signal?.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (encoderError) {
          throw encoderError;
        }

        // Enforce strict encoder queue backpressure before rendering/capturing next frame
        while (encoder.encodeQueueSize > 5) {
          if (signal?.aborted) {
            throw new DOMException('Export cancelled', 'AbortError');
          }
          if (encoderError) {
            throw encoderError;
          }
          await waitForDequeueOrTick(encoder);
        }

        if (signal?.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (encoderError) {
          throw encoderError;
        }

        const t = (i % baseFrames) / baseFrames;
        const timestampUs = Math.round((i * 1_000_000) / fps);
        const nextTimestampUs = Math.round(((i + 1) * 1_000_000) / fps);
        const durationUs = Math.max(1, nextTimestampUs - timestampUs);

        // Synchronous deterministic render -> immediate VideoFrame capture -> encode -> close
        const renderStartMs = performance.now();
        renderTarget.renderDeterministicFrame(t);
        const renderEndMs = performance.now();

        const frame = new VideoFrame(renderTarget.canvas, {
          timestamp: timestampUs,
          duration: durationUs,
        });
        const captureEndMs = performance.now();

        try {
          encoder.encode(frame, { keyFrame: i % fps === 0 });
        } finally {
          frame.close();
        }
        const encodeEndMs = performance.now();

        const elapsedMs = encodeEndMs - startMs;
        const completed = i + 1;
        const percent = Math.round((completed / totalFrames) * 100);
        const avgPerFrameMs = elapsedMs / completed;
        const estimatedRemainingMs = Math.max(
          0,
          Math.round(avgPerFrameMs * (totalFrames - completed)),
        );

        onProgress?.({
          phase: 'rendering',
          currentFrame: completed,
          totalFrames,
          percent,
          elapsedMs,
          estimatedRemainingMs,
          encodeQueueSize: encoder.encodeQueueSize,
          codec,
          lastRenderMs: Math.round(renderEndMs - renderStartMs),
          lastCaptureMs: Math.round(captureEndMs - renderEndMs),
          lastEncodeMs: Math.round(encodeEndMs - captureEndMs),
        });

        await yieldToMainThread();
      }

      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encoderError) {
        throw encoderError;
      }

      onProgress?.({
        phase: 'finalizing',
        currentFrame: totalFrames,
        totalFrames,
        percent: 99,
        elapsedMs: performance.now() - startMs,
        estimatedRemainingMs: 0,
        encodeQueueSize: encoder.encodeQueueSize,
        codec,
      });

      await encoder.flush();
      if (encoderError) {
        throw encoderError;
      }

      muxer.finalize();
      encoder.close();

      const buffer = target.buffer;
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const totalElapsedMs = performance.now() - startMs;

      onProgress?.({
        phase: 'done',
        currentFrame: totalFrames,
        totalFrames,
        percent: 100,
        elapsedMs: totalElapsedMs,
        estimatedRemainingMs: 0,
        encodeQueueSize: 0,
        codec,
      });

      return {
        blob,
        buffer,
        width,
        height,
        fps,
        totalFrames,
        durationSec: durationSec * repeatCount,
        codec,
        byteLength: buffer.byteLength,
        elapsedMs: totalElapsedMs,
      };
    } catch (err) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      onProgress?.({
        phase: isAbort ? 'cancelled' : 'error',
        currentFrame: 0,
        totalFrames,
        percent: 0,
        elapsedMs: performance.now() - startMs,
        estimatedRemainingMs: 0,
        encodeQueueSize: 0,
        codec,
      });
      throw err;
    } finally {
      if (encoder.state !== 'closed') {
        try {
          encoder.close();
        } catch {
          // Ignore close error during teardown
        }
      }
      renderTarget.endExportSession();
    }
  }
}
