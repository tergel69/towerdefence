const group = (type, count, interval) => ({ type, count, interval });

export const arcadeWaves = [
  [group('normal', 8, 0.65)],
  [group('fast', 12, 0.38), group('normal', 5, 0.45)],
  [group('tank', 4, 0.8), group('fast', 10, 0.38)],
  [group('shielded', 6, 0.55), group('fast', 13, 0.34)],
  [group('healer', 2, 0.65), group('tank', 6, 0.68), group('normal', 8, 0.4)],
  [group('boss', 1, 0.9), group('shielded', 6, 0.55), group('fast', 14, 0.32)],
];

const pressureWaves = [
  {
    name: 'Vanguard',
    detail: 'Fast reinforcements lead the assault. Cover bends with slow or area damage.',
    group: group('fast', 9, 0.24),
    reward: 45,
  },
  {
    name: 'Iron column',
    detail: 'Shielded reinforcements soak up the first volleys. Give heavy hitters a long firing lane.',
    group: group('shielded', 6, 0.53),
    reward: 65,
  },
  {
    name: 'Field hospital',
    detail: 'Healers arrive early with the escort. Overlap tower ranges to finish enemies before they recover.',
    group: group('healer', 3, 0.72),
    reward: 85,
  },
];

export function getEndlessPressure(wave) {
  return wave > 0 && wave % 5 === 0 ? pressureWaves[(wave / 5 - 1) % pressureWaves.length] : null;
}

export function getCampaignClearBonus(wave, noLeaks) {
  return noLeaks ? Math.min(50, 15 + wave * 5) : 0;
}

export function getWaveRest(mode, autoStart) {
  if (mode === 'arcade') return 1.25;
  if (mode === 'endless') return 7;
  return autoStart ? 2.25 : 0;
}

export function getCheckpointWave(wave, wasActive) {
  if (!Number.isSafeInteger(wave) || wave < 0) return 0;
  return Math.max(0, wave - Number(wasActive));
}

export function getThreatAdvice(entries) {
  const types = new Set(entries.map(({ type }) => type));
  if (types.has('healer') || types.has('medic')) return 'Overlap tower ranges to finish targets before healers recover them.';
  if (types.has('boss') || types.has('tank') || types.has('shielded')) return 'Put upgraded single-target towers where enemies stay in range longest.';
  if (types.has('fast') || types.has('swarmQueen')) return 'Cover bends with slowing or area damage to catch tightly packed groups.';
  return 'Build on the inside of a bend so each tower covers more of the route.';
}
