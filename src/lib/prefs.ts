/** Small choices kept on this device, such as favorite objects. Losing them does no harm. */
export function readPref<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(`murdoku ${key}`);
    return saved === null ? fallback : (JSON.parse(saved) as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(`murdoku ${key}`, JSON.stringify(value));
  } catch {
    // Private browsing or a full disk: the choice lasts until the page closes.
  }
}
