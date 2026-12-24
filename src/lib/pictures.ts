/** The part of a picture to keep, in the picture's own pixels. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

const open = (source: Blob | string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      releasePicture(image);
      reject(new Error('Not a picture this browser can open'));
    };
    image.src = typeof source === 'string' ? source : URL.createObjectURL(source);
  });

/** To be called when a picture made from a file is no longer shown, or the file stays in memory. */
export function releasePicture({ src }: HTMLImageElement): void {
  if (src.startsWith('blob:')) URL.revokeObjectURL(src);
}

/** iPhone photos. The file says so at its start, whatever its name is. */
async function isHeic(file: Blob): Promise<boolean> {
  const start = new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer());
  return /^ftyp(hei|hev|mif1|msf1)/.test(start);
}

/** A file, or a picture kept as a data URL. One from a file has to be released after use. */
export async function loadPicture(source: Blob | string): Promise<HTMLImageElement> {
  try {
    return await open(source);
  } catch (error) {
    if (typeof source === 'string' || !(await isHeic(source))) throw error;
    // Only Safari opens these by itself. The converter is large, so it's fetched when it's needed.
    const { heicTo } = await import('heic-to');
    return open(await heicTo({ blob: source, type: 'image/jpeg', quality: 0.92 }));
  }
}

/**
 * Cuts and shrinks a picture, and returns it as a data URL. Drawing it again also drops the location
 * and other details a phone stores in its photos.
 */
export function cropPicture(
  image: HTMLImageElement | HTMLCanvasElement,
  crop: Crop,
  longest = 320,
): string {
  const scale = Math.min(1, longest / Math.max(crop.width, crop.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(crop.width * scale));
  canvas.height = Math.max(1, Math.round(crop.height * scale));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  // Safari can't write WebP and answers with PNG, which keeps see-through edges but is larger.
  return canvas.toDataURL('image/webp', 0.85);
}
