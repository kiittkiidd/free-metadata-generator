export interface CompressedPreview {
  base64: string;
  mimeType: string;
  compressedSize: number;
  width: number;
  height: number;
  previewUrl: string;
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm']);
const UNSUPPORTED_VECTOR_EXTENSIONS = new Set(['eps', 'ai', 'pdf']);

export function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
}

export function classifyFile(file: File): 'image' | 'video' | 'unsupported' {
  const ext = getFileExtension(file.name);
  if (UNSUPPORTED_VECTOR_EXTENSIONS.has(ext)) return 'unsupported';
  if (VIDEO_EXTENSIONS.has(ext) || file.type.startsWith('video/')) return 'video';
  if (IMAGE_EXTENSIONS.has(ext) || file.type.startsWith('image/')) return 'image';
  return 'unsupported';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

let workerInstance: Worker | null = null;
let workerDisabled = false;
const pendingJobs = new Map<
  string,
  { resolve: (res: CompressedPreview) => void; reject: (err: Error) => void; file: File; maxEdge: number; quality: number }
>();

function getWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./imageWorker.ts', import.meta.url), { type: 'module' });
    workerInstance.onmessage = (event) => {
      const data = event.data as {
        id: string;
        ok: boolean;
        buffer?: ArrayBuffer;
        mimeType?: string;
        width?: number;
        height?: number;
        error?: string;
      };
      const job = pendingJobs.get(data.id);
      if (!job) return;
      pendingJobs.delete(data.id);

      if (data.ok && data.buffer) {
        const mimeType = data.mimeType ?? 'image/jpeg';
        const blob = new Blob([data.buffer], { type: mimeType });
        job.resolve({
          base64: arrayBufferToBase64(data.buffer),
          mimeType,
          compressedSize: blob.size,
          width: data.width ?? 0,
          height: data.height ?? 0,
          previewUrl: URL.createObjectURL(blob),
        });
        return;
      }

      if (data.error === 'FALLBACK_MAIN_THREAD') {
        workerDisabled = true;
      }
      compressImageOnMainThread(job.file, job.maxEdge, job.quality).then(job.resolve, job.reject);
    };
    workerInstance.onerror = () => {
      workerDisabled = true;
      for (const [id, job] of pendingJobs.entries()) {
        pendingJobs.delete(id);
        compressImageOnMainThread(job.file, job.maxEdge, job.quality).then(job.resolve, job.reject);
      }
    };
  }
  return workerInstance;
}

async function drawToJpeg(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxEdge: number,
  quality: number,
): Promise<CompressedPreview> {
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas context.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('Canvas encoding failed.'))),
      'image/jpeg',
      quality,
    );
  });
  const buffer = await blob.arrayBuffer();
  return {
    base64: arrayBufferToBase64(buffer),
    mimeType: 'image/jpeg',
    compressedSize: blob.size,
    width: srcW,
    height: srcH,
    previewUrl: URL.createObjectURL(blob),
  };
}

function compressImageOnMainThread(
  file: File,
  maxEdge: number,
  quality: number,
): Promise<CompressedPreview> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const result = await drawToJpeg(img, img.naturalWidth, img.naturalHeight, maxEdge, quality);
        resolve(result);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to compress image.'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Browser could not decode this image file.'));
    };
    img.src = objectUrl;
  });
}

function extractVideoFrame(file: File, maxEdge: number, quality: number): Promise<CompressedPreview> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    video.onloadedmetadata = () => {
      const target = Math.min(1, Math.max(0.1, (video.duration || 0) * 0.2));
      video.currentTime = Number.isFinite(target) ? target : 0;
    };

    video.onseeked = async () => {
      try {
        const result = await drawToJpeg(video, video.videoWidth, video.videoHeight, maxEdge, quality);
        resolve(result);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to extract video frame.'));
      } finally {
        cleanup();
      }
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Browser could not decode this video file.'));
    };

    video.src = objectUrl;
  });
}

export function compressAssetPreview(
  id: string,
  file: File,
  maxEdge = 768,
  quality = 0.78,
): Promise<CompressedPreview> {
  const kind = classifyFile(file);
  if (kind === 'video') {
    return extractVideoFrame(file, maxEdge, quality);
  }
  if (kind === 'unsupported') {
    return Promise.reject(
      new Error('EPS/AI/PDF cannot be rasterized directly in browser. Drop a matching JPG preview instead.'),
    );
  }

  const ext = getFileExtension(file.name);
  if (ext === 'svg') {
    return compressImageOnMainThread(file, maxEdge, quality);
  }

  const worker = getWorker();
  if (!worker) {
    return compressImageOnMainThread(file, maxEdge, quality);
  }

  return new Promise((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, file, maxEdge, quality });
    worker.postMessage({ id, file, maxEdge, quality });
  });
}
