import * as THREE from 'three';
import type { PackedTab } from './atlasPacker';
import type { StudioViewport } from './viewport';
import type { VideoFps, VideoResolution } from './types';

export interface VideoRenderOptions {
  resolution: VideoResolution;
  fps: VideoFps;
  secondsPerAsset: number;
  secondsGroupFinale: number;
  fileBaseName: string;
  onProgress?: (label: string, ratio: number) => void;
}

export interface VideoRenderHandle {
  cancel: () => void;
  promise: Promise<{ filename: string; cancelled: boolean }>;
}

const RES_DIMENSIONS: Record<VideoResolution, { width: number; height: number }> = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
};

function selectBitrate(resolution: VideoResolution, fps: VideoFps): number {
  if (resolution === '1080p') return fps === 60 ? 22_000_000 : 16_000_000;
  return fps === 60 ? 14_000_000 : 9_500_000;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Capture a crisp 720p or 1080p (30 or 60 FPS) WebM showcase reel directly
 * from the WebGL canvas using `captureStream` + `MediaRecorder`.
 */
export function startShowcaseVideoRender(
  viewport: StudioViewport,
  layout: PackedTab,
  options: VideoRenderOptions,
): VideoRenderHandle {
  const canvas = viewport.renderer.domElement;
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    throw new Error('Video capture (MediaRecorder / captureStream) is not supported in this browser.');
  }

  const { width, height } = RES_DIMENSIONS[options.resolution];
  const restore = viewport.beginCapture(width, height);
  const objects = viewport.getCaptureObjects();
  const groupBounds = viewport.getShowcaseBounds();
  const groupCenter = new THREE.Vector3();
  const groupSphere = new THREE.Sphere();
  groupBounds.getCenter(groupCenter);
  groupBounds.getBoundingSphere(groupSphere);
  const groupDist = Math.max(3.6, groupSphere.radius * 2.45);

  const mime =
    ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m),
    ) ?? '';

  const stream = canvas.captureStream(options.fps);
  const bitrate = selectBitrate(options.resolution, options.fps);
  const recorder = new MediaRecorder(
    stream,
    mime ? { mimeType: mime, videoBitsPerSecond: bitrate } : { videoBitsPerSecond: bitrate },
  );

  const chunks: Blob[] = [];
  let cancelled = false;
  let rafId = 0;

  const soloTotal = layout.props.length * options.secondsPerAsset;
  const totalSec = soloTotal + options.secondsGroupFinale;
  const filename = `${options.fileBaseName}_${options.resolution}_${options.fps}fps_showcase.webm`;

  const promise = new Promise<{ filename: string; cancelled: boolean }>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = () => {
      cancelAnimationFrame(rafId);
      stream.getTracks().forEach((t) => t.stop());
      restore();
      reject(new Error('MediaRecorder encountered an encoding error.'));
    };

    recorder.onstop = () => {
      cancelAnimationFrame(rafId);
      stream.getTracks().forEach((t) => t.stop());
      restore();
      if (!cancelled && chunks.length > 0) {
        downloadBlob(new Blob(chunks, { type: mime || 'video/webm' }), filename);
        options.onProgress?.(`Saved ${filename}`, 1);
      }
      resolve({ filename, cancelled });
    };

    const startTime = performance.now();
    let lastTime = startTime;
    recorder.start(250);

    const frame = () => {
      if (cancelled) return;
      const now = performance.now();
      const elapsed = (now - startTime) / 1000;
      const delta = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (elapsed >= totalSec) {
        recorder.stop();
        return;
      }

      if (elapsed < soloTotal && layout.props.length > 0) {
        const idx = Math.min(layout.props.length - 1, Math.floor(elapsed / options.secondsPerAsset));
        const localT = (elapsed - idx * options.secondsPerAsset) / options.secondsPerAsset;
        const prop = layout.props[idx];
        const obj = objects[idx];

        objects.forEach((o, i) => {
          o.visible = i === idx;
        });

        if (obj) {
          obj.position.set(0, 0, 0);
          if (prop.blueprint.onAnimate) prop.blueprint.onAnimate(obj, delta, elapsed);
        }

        prop.geometry.computeBoundingBox();
        prop.geometry.computeBoundingSphere();
        const box = prop.geometry.boundingBox ?? new THREE.Box3();
        const sphere = prop.geometry.boundingSphere ?? new THREE.Sphere(new THREE.Vector3(), 1);
        const center = new THREE.Vector3();
        box.getCenter(center);
        const dist = Math.max(2.0, sphere.radius * 3.15);
        const ang = -Math.PI * 0.25 + localT * Math.PI * 2;
        viewport.camera.position.set(
          center.x + Math.sin(ang) * dist,
          center.y + sphere.radius * 0.92,
          center.z + Math.cos(ang) * dist,
        );
        viewport.camera.lookAt(center);
        options.onProgress?.(
          `Recording ${options.resolution} @ ${options.fps} FPS · ${idx + 1}/${layout.props.length} ${prop.blueprint.name}`,
          elapsed / totalSec,
        );
      } else {
        const placements = viewport.getShowcasePositions();
        objects.forEach((o, i) => {
          o.visible = true;
          const pos = placements[i] ?? { x: 0, z: 0 };
          o.position.set(pos.x, 0, pos.z);
          if (layout.props[i]?.blueprint.onAnimate) {
            layout.props[i].blueprint.onAnimate!(o, delta, elapsed);
          }
        });
        const gT = (elapsed - soloTotal) / Math.max(options.secondsGroupFinale, 0.1);
        const ang = Math.PI * 0.18 + gT * Math.PI * 1.15;
        viewport.camera.position.set(
          groupCenter.x + Math.sin(ang) * groupDist,
          groupCenter.y + groupDist * 0.56,
          groupCenter.z + Math.cos(ang) * groupDist,
        );
        viewport.camera.lookAt(groupCenter);
        options.onProgress?.(
          `Recording ${options.resolution} @ ${options.fps} FPS · Group Finale`,
          elapsed / totalSec,
        );
      }

      viewport.renderNow();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
  });

  return {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (recorder.state !== 'inactive') recorder.stop();
    },
    promise,
  };
}
