import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setAssets, type Assets } from '../model/assets.ts';
import type { CustomObject } from '../model/customObjects.ts';
import { isPageId } from '../model/tracing.ts';
import { loadAssets, saveAssets, savePages } from './draftStore.ts';

export interface AssetActions {
  assets: Assets;
  saveObject: (object: CustomObject) => void;
  /** Keeps a portrait picture and returns its new id. */
  addPicture: (data: string) => string;
  /** Adds what isn't here yet. Throws if it couldn't be saved. */
  addMissing: (found: Assets) => Promise<void>;
  /** Reads them again after a sync. */
  reload: () => void;
}

/** The player's own objects and portrait pictures, kept on this device. */
export function useAssets(onProblem: (text: string) => void): AssetActions {
  const [assets, setState] = useState<Assets>({ customObjects: [], pictures: {} });
  const latest = useRef(assets);
  /** For each load that is still going on: what was added since it started. */
  const loading = useRef(new Set<Assets[]>());

  const show = useCallback((next: Assets) => {
    latest.current = next;
    // Drawing looks these up by id, so they have to be there before the next render.
    setAssets(next);
    setState(next);
  }, []);

  const merge = useCallback(
    (changed: Assets) => {
      for (const added of loading.current) added.push(changed);
      const ids = new Set(changed.customObjects.map((object) => object.id));
      const now = latest.current;
      show({
        customObjects: [
          ...now.customObjects.filter((object) => !ids.has(object.id)),
          ...changed.customObjects,
        ],
        pictures: { ...now.pictures, ...changed.pictures },
      });
    },
    [show],
  );

  const reload = useCallback(() => {
    const added: Assets[] = [];
    loading.current.add(added);
    // Storage problems are already reported where the board loads.
    loadAssets().then(
      (found) => {
        loading.current.delete(added);
        show(found);
        // Only these are newer than what was found. The rest on screen may be older.
        for (const item of added) merge(item);
      },
      () => void loading.current.delete(added),
    );
  }, [show, merge]);
  useEffect(reload, [reload]);

  return useMemo(() => {
    const keep = (changed: Assets, problem: string) => {
      merge(changed);
      saveAssets(changed).catch(() => onProblem(problem));
    };
    return {
      assets,
      reload,
      saveObject: (object) =>
        keep({ customObjects: [object], pictures: {} }, 'Your object couldn’t be saved.'),
      addPicture: (data) => {
        const id = crypto.randomUUID();
        keep({ customObjects: [], pictures: { [id]: data } }, 'The picture couldn’t be saved.');
        return id;
      },
      addMissing: async (found) => {
        // What is on screen may not have finished loading.
        const stored = await loadAssets();
        const mine = new Set(
          [...stored.customObjects, ...latest.current.customObjects].map(({ id }) => id),
        );
        const here = { ...stored.pictures, ...latest.current.pictures };
        const pictures = Object.entries(found.pictures);
        await savePages(Object.fromEntries(pictures.filter(([id]) => isPageId(id))));
        const missing: Assets = {
          customObjects: found.customObjects.filter(({ id }) => !mine.has(id)),
          pictures: Object.fromEntries(pictures.filter(([id]) => !isPageId(id) && !(id in here))),
        };
        await saveAssets(missing);
        merge(missing);
      },
    };
  }, [assets, merge, onProblem, reload]);
}
