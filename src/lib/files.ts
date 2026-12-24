/**
 * Hands the player a text file. On a phone this opens the share sheet, because a home-screen app has
 * no downloads list; elsewhere it downloads. Call it straight from a tap. `needs-tap` means the browser
 * wants a new tap, because making the file took too long after the last one.
 */
export async function shareFile(
  name: string,
  text: string,
): Promise<'done' | 'canceled' | 'needs-tap'> {
  const file = new File([text], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'done';
    } catch (error) {
      // The player closed the share sheet.
      if (error instanceof DOMException && error.name === 'AbortError') return 'canceled';
      if (error instanceof DOMException && error.name === 'NotAllowedError') return 'needs-tap';
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'done';
}
