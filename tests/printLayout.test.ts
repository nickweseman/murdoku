import { describe, expect, it } from 'vitest';
import { printedFacts, printedWidth } from '../src/model/printLayout.ts';
import { createGrid } from '../src/model/puzzle.ts';

describe('the printed page', () => {
  it('gives one grid the whole page, and keeps tiny ones of several from filling it', () => {
    const one = createGrid(6, 6);
    const tiny = createGrid(2, 3);
    expect(printedWidth([one], one)).toBeUndefined();
    expect(printedWidth([one, tiny], one)).toBe('216mm');
    expect(printedWidth([one, tiny], tiny)).toBe('108mm');
  });

  it('says which group somebody is in', () => {
    expect(printedFacts({ isVictim: false, group: 'Knight', traits: [] })).toBe(' (Knight)');
    expect(printedFacts({ isVictim: true, group: 'Noble', traits: ['Beard'] })).toBe(
      ' (victim, Noble, Beard)',
    );
    expect(printedFacts({ isVictim: false, traits: [] })).toBe('');
  });
});
