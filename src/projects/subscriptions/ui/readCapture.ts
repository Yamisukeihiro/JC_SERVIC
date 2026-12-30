// Les seules ressources du moteur proviennent de notre build, jamais d'un CDN.
const base = '/manager/ocr/v7/';
const mimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export class CaptureError extends Error {}

async function rasterize(file: File, signal: AbortSignal) {
  if (!mimeTypes.has(file.type) || !file.size || file.size > 8 * 1024 * 1024) {
    throw new CaptureError('Choisissez une image PNG, JPG ou WebP de 8 Mo maximum.');
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const magic = String.fromCharCode(...header);
  if (!((file.type === 'image/png' && magic.startsWith('\x89PNG\r\n\x1a\n'))
    || (file.type === 'image/jpeg' && magic.startsWith('\xff\xd8\xff'))
    || (file.type === 'image/webp' && magic.startsWith('RIFF') && magic.slice(8) === 'WEBP'))) {
    throw new CaptureError('Fichier illisible. Choisissez une autre capture.');
  }
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    signal.throwIfAborted();
    const { width, height } = bitmap;
    if (width * height > 16_000_000 || Math.max(width, height) > 8192 || Math.min(width, height) < 48) {
      throw new CaptureError('Recadrez l’image sur un seul abonnement, avec les dates et le nom du service.');
    }
    const scale = Math.min(2, 1600 / width, 3000 / height, Math.sqrt(2_800_000 / (width * height)));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error();
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.round((data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10);
      total += data[i];
    }
    const dark = total < 128 * data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const gray = dark ? 255 - data[i] : data[i];
      data[i] = data[i + 1] = data[i + 2] = gray * 1.2 - 25;
    }
    ctx.putImageData(pixels, 0, 0);
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error()), 'image/png'));
    return new Uint8Array(await image.arrayBuffer());
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

export async function readCapture(file: File, signal: AbortSignal, progress: (n: number) => void) {
  const image = await rasterize(file, signal);
  signal.throwIfAborted();
  // Protocole du worker Tesseract.js 7.0.0 épinglé. Garder le Worker natif
  // permet de l'arrêter même pendant le téléchargement ou l'initialisation.
  const worker = new Worker(base + 'worker.min.js');
  const command = (action: string, payload: object) => new Promise<{ text: string; confidence: number }>((resolve, reject) => {
    signal.throwIfAborted();
    const failed = () => reject(new Error('OCR'));
    const cleanup = () => signal.removeEventListener('abort', failed);
    signal.addEventListener('abort', failed, { once: true });
    worker.onerror = worker.onmessageerror = () => { cleanup(); failed(); };
    worker.onmessage = ({ data }) => {
      if (data.jobId !== action) return;
      if (data.status === 'progress') {
        if (action === 'recognize') progress(Math.round(100 * data.data.progress));
        return;
      }
      cleanup();
      if (data.status === 'resolve') resolve(data.data);
      else failed();
    };
    worker.postMessage({ workerId: 'capture', jobId: action, action, payload },
      action === 'recognize' ? [image.buffer] : []);
  });
  try {
    await command('load', { options: { lstmOnly: true, corePath: base + 'tesseract-core-lstm.wasm.js' } });
    await command('loadLanguage', { langs: 'fra', options: {
      langPath: base, cacheMethod: 'none', gzip: true, lstmOnly: true,
    } });
    await command('initialize', { langs: 'fra', oem: 1, config: {} });
    await command('setParameters', { params: { tessedit_pageseg_mode: '6', user_defined_dpi: '300' } });
    const data = await command('recognize', { image, options: {}, output: { text: true } });
    return { text: data.text, confidence: data.confidence };
  } finally {
    worker.terminate();
  }
}
