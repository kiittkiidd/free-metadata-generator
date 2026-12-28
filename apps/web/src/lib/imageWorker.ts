interface CompressMessage {
  id: string;
  file: File;
  maxEdge: number;
  quality: number;
}

interface CompressResult {
  id: string;
  ok: boolean;
  buffer?: ArrayBuffer;
  mimeType?: string;
  width?: number;
  height?: number;
  error?: string;
}

self.onmessage = async (event: MessageEvent<CompressMessage>) => {
  const { id, file, maxEdge, quality } = event.data;
  try {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
      throw new Error('FALLBACK_MAIN_THREAD');
    }

    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      throw new Error('FALLBACK_MAIN_THREAD');
    }

    // Fill matte white behind transparent PNGs before JPEG encoding.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const originalWidth = bitmap.width;
    const originalHeight = bitmap.height;
    bitmap.close();

    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    const buffer = await blob.arrayBuffer();
    const reply: CompressResult = {
      id,
      ok: true,
      buffer,
      mimeType: blob.type || 'image/jpeg',
      width: originalWidth,
      height: originalHeight,
    };
    (self as unknown as Worker).postMessage(reply, [buffer]);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Compression failed.';
    const reply: CompressResult = { id, ok: false, error: message };
    (self as unknown as Worker).postMessage(reply);
  }
};
