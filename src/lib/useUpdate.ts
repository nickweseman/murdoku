import { useCallback, useEffect, useRef, useState } from 'react';

const LOOK_AGAIN_MS = 60 * 60 * 1000;

/**
 * Keeps the app's files on the device (see `pwa/service-worker.js`), and tells when a newer version
 * has been downloaded. That one is only used once the player asks for it.
 */
export function useUpdate(): { ready: boolean; updating: boolean; use: () => void } {
  const [ready, setReady] = useState(false);
  const [updating, setUpdating] = useState(false);
  const registration = useRef<ServiceWorkerRegistration>(undefined);
  const asked = useRef(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const workers = navigator.serviceWorker;
    let ended = false;
    /** The first version has nothing to replace, so it isn't news. */
    const look = () => {
      if (!ended && registration.current?.waiting && workers.controller) setReady(true);
    };
    const onFound = () => {
      registration.current?.installing?.addEventListener('statechange', look);
    };
    // Fails without a connection or with an expired sign-in. The next time will do.
    const check = () => {
      if (document.visibilityState === 'visible') registration.current?.update().catch(() => {});
    };
    const onTaken = () => {
      if (asked.current) window.location.reload();
      // Another tab chose the new version. This one goes on as it is until the player reloads it.
      else setReady(true);
    };
    workers.register('/sw.js', { updateViaCache: 'none' }).then(
      (found) => {
        if (ended) return;
        registration.current = found;
        found.addEventListener('updatefound', onFound);
        onFound();
        look();
      },
      () => {},
    );
    workers.addEventListener('controllerchange', onTaken);
    document.addEventListener('visibilitychange', check);
    const regularly = setInterval(check, LOOK_AGAIN_MS);
    // Asks the browser not to clear the boards when it runs low on space.
    void navigator.storage?.persist?.().catch(() => {});
    return () => {
      ended = true;
      registration.current?.removeEventListener('updatefound', onFound);
      workers.removeEventListener('controllerchange', onTaken);
      document.removeEventListener('visibilitychange', check);
      clearInterval(regularly);
    };
  }, []);

  const use = useCallback(() => {
    const waiting = registration.current?.waiting;
    if (!waiting) return window.location.reload();
    asked.current = true;
    // Usually at once, but a busy browser can take a while to let go of the old version.
    setUpdating(true);
    waiting.postMessage('use-now');
  }, []);

  return { ready, updating, use };
}
