/**
 * Whether a press was outside a box. The element that was pressed doesn't tell, because the backdrop,
 * the scroll bar and the empty space of a dialog all count as the dialog itself.
 */
export const isOutside = (
  { clientX, clientY }: { clientX: number; clientY: number },
  box: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>,
): boolean =>
  clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
