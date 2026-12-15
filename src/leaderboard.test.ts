import { describe, expect, it } from 'vitest';
import { BOARD_NAME_MAX, cleanName, NAME_MAX, shortName } from './leaderboard';

describe('leaderboard names', () => {
  it('limits typed names to NAME_MAX characters and strips markup', () => {
    expect(cleanName('  <b>Captain Jack Sparrow</b> ')).toBe('bCaptain Jac');
    expect(Array.from(cleanName('a'.repeat(40))).length).toBe(NAME_MAX);
  });

  it('cuts long names on the 3D board with an ellipsis', () => {
    expect(shortName('Bagus')).toBe('Bagus');
    expect(shortName('Bartholomew Roberts')).toBe('Bartholom…');
    expect(Array.from(shortName('Bartholomew Roberts')).length).toBe(BOARD_NAME_MAX);
  });
});
