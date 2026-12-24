/** The part of a picture to keep, in the picture's own pixels. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function loadPicture(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Not a picture this browser can open'));
    image.src = URL.createObjectURL(file);
  });
}

/**
 * Cuts and shrinks a picture, and returns it as a data URL. Drawing it again also drops the location
 * and other details a phone stores in its photos.
 */
export function cropPicture(image: HTMLImageElement, crop: Crop, longest = 320): string {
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
