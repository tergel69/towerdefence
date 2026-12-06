import { arcadeWaves, getCheckpointWave, getCampaignClearBonus, getEndlessPressure, getWaveRest } from './matchProfiles';

test('Blitz is six authored waves and places its boss in the finale', () => {
  expect(arcadeWaves).toHaveLength(6);
  expect(arcadeWaves.slice(0, 5).flat().some((group) => group.type === 'boss')).toBe(false);
  expect(arcadeWaves[5].filter((group) => group.type === 'boss')).toHaveLength(1);
});

test('Endless previews a distinct pressure wave at each five-wave milestone', () => {
  expect(getEndlessPressure(4)).toBeNull();
  const milestones = [5, 10, 15].map(getEndlessPressure);
  expect(new Set(milestones.map((event) => event.name)).size).toBe(3);
  expect(getEndlessPressure(20)).toEqual(milestones[0]);
});

test('campaign bonus rewards clean clears and scales within a sensible limit', () => {
  expect(getCampaignClearBonus(1, true)).toBe(20);
  expect(getCampaignClearBonus(5, true)).toBeGreaterThan(20);
  expect(getCampaignClearBonus(100, true)).toBeLessThanOrEqual(50);
  expect(getCampaignClearBonus(5, false)).toBe(0);
});

test('mode-specific downtime leaves room to rebuild in Endless', () => {
  expect(getWaveRest('endless', false)).toBeGreaterThan(getWaveRest('arcade', false));
  expect(getWaveRest('campaign', false)).toBe(0);
  expect(getWaveRest('campaign', true)).toBeGreaterThan(0);
});

test('legacy active saves retry their interrupted wave', () => {
  expect(getCheckpointWave(5, true)).toBe(4);
  expect(getCheckpointWave(5, false)).toBe(5);
  expect(getCheckpointWave(0, true)).toBe(0);
});
