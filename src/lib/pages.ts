import { useEffect, useState } from 'react';
import type { GridPhoto } from '../model/puzzle.ts';
import { findBend, straighten, type Pixels } from '../model/straighten.ts';
import { loadPages } from './draftStore.ts';
import { loadPicture, releasePicture } from './pictures.ts';
import { createApi } from './syncApi.ts';
import { putPicture } from './syncStore.ts';

/** Photos of book pages: making them small enough to keep, finding them again, straightening them. */

const LONGEST = 2400;
/** As text. The storage and the server both stop at 2 million. */
const MAX_TEXT = 1_950_000;

function draw(
  image: HTMLImageElement,
  width: number,
  height: number,
  turned = false,
): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = turned ? height : width;
  canvas.height = turned ? width : height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  if (turned) {
    context.translate(height, 0);
    context.rotate(Math.PI / 2);
  }
  context.drawImage(image, 0, 0, width, height);
  return context;
}

/** Drawing the photo again drops the location and other details that a phone stores in it. */
function shrink(image: HTMLImageElement, turned = false): string {
  const { naturalWidth, naturalHeight } = image;
  for (let longest = LONGEST; ; longest *= 0.8) {
    const scale = Math.min(1, longest / Math.max(naturalWidth, naturalHeight));
    const [width, height] = [Math.round(naturalWidth * scale), Math.round(naturalHeight * scale)];
    const { canvas } = draw(image, width, height, turned);
    for (const quality of [0.85, 0.75, 0.65]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_TEXT) return data;
    }
  }
}

export async function toPage(file: Blob): Promise<string> {
  const image = await loadPicture(file);
  try {
    return shrink(image);
  } finally {
    releasePicture(image);
  }
}
export const turned = async (page: string): Promise<string> =>
  shrink(await loadPicture(page), true);

/** Smaller than the page itself, because reading every point of a photo takes a lot of memory. */
export async function readPixels(page: string, longest = 2000): Promise<Pixels> {
  const image = await loadPicture(page);
  const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale);
  const height = Math.round(image.naturalHeight * scale);
  return draw(image, width, height).getImageData(0, 0, width, height);
}

// --- Finding them ---------------------------------------------------------------------------------

const listeners = new Set<() => void>();
/** To be called when a sync brought pictures. */
export const pagesArrived = () => listeners.forEach((listener) => listener());

const api = createApi();

/** From this device, or else from the server. */
export async function findPage(id: string): Promise<string | undefined> {
  const here = (await loadPages([id]))[id];
  if (here) return here;
  const found = await api.getPicture(id);
  if (found) await putPicture(id, found);
  return found;
}

/** Undefined while it loads, and null when it can't be found now. */
function useFound<T>(
  key: string | undefined,
  find: () => Promise<T | undefined>,
): T | null | undefined {
  const [found, setFound] = useState<{ key: string; value: T | null }>();
  useEffect(() => {
    if (key === undefined) return;
    let stale = false;
    let missing = false;
    const look = () =>
      find().then(
        (value) => {
          missing = value === undefined;
          if (!stale) setFound({ key, value: value ?? null });
        },
        () => {
          missing = true;
          if (!stale) setFound({ key, value: null });
        },
      );
    void look();
    const again = () => void (missing && look());
    listeners.add(again);
    window.addEventListener('online', again);
    return () => {
      stale = true;
      listeners.delete(again);
      window.removeEventListener('online', again);
    };
  }, [key]);
  return found && found.key === key ? found.value : undefined;
}

export const usePage = (id: string | undefined) => useFound(id, () => findPage(id!));

// --- Straightening --------------------------------------------------------------------------------

/** A strip around the grid stays visible, in squares, so windows on the outer wall can be seen. */
export const PHOTO_MARGIN = 0.4;
const SQUARE = 110;
const LONGEST_FLAT = 1800;

/** Straightened photos as addresses, the newest last. */
const flat = new Map<string, Promise<string | undefined>>();
/** How many mounted boards are showing each straightened photo. */
const inUse = new Map<string, number>();

function trimFlat() {
  for (const [old, address] of [...flat]) {
    if (flat.size <= 8) break;
    if ((inUse.get(old) ?? 0) > 0) continue;
    flat.delete(old);
    void address.then((url) => url && URL.revokeObjectURL(url)).catch(() => {});
  }
}

async function flatten({ pictureId, corners, rows, columns }: GridPhoto) {
  const page = await findPage(pictureId);
  if (!page) return undefined;
  const wide = columns + 2 * PHOTO_MARGIN;
  const tall = rows + 2 * PHOTO_MARGIN;
  const scale = Math.min(SQUARE, LONGEST_FLAT / Math.max(wide, tall));
  const pixels = await readPixels(page);
  const { data, width, height } = straighten(
    pixels,
    corners,
    Math.round(wide * scale),
    Math.round(tall * scale),
    { x: PHOTO_MARGIN / columns, y: PHOTO_MARGIN / rows },
    findBend(pixels, corners, rows, columns),
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(width, height);
  image.data.set(data);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  return blob ? URL.createObjectURL(blob) : undefined;
}

/** The address of the straightened photo. */
export function useStraightened(photo: GridPhoto | undefined): string | null | undefined {
  const key = photo && JSON.stringify([photo.pictureId, photo.corners, photo.rows, photo.columns]);
  useEffect(() => {
    if (!key) return;
    inUse.set(key, (inUse.get(key) ?? 0) + 1);
    return () => {
      const left = (inUse.get(key) ?? 1) - 1;
      if (left > 0) inUse.set(key, left);
      else inUse.delete(key);
      trimFlat();
    };
  }, [key]);
  return useFound(key, async () => {
    const known = flat.get(key!);
    const work = known ?? flatten(photo!);
    flat.delete(key!);
    flat.set(key!, work);
    trimFlat();
    try {
      const found = await work;
      if (!found) flat.delete(key!);
      return found;
    } catch (error) {
      flat.delete(key!);
      throw error;
    }
  });
}
