import React from 'react';

export default function WavePreview({
  waveNumber, entries = [], bonusGold = 0, cleanBonus = 0, pressure, advice, visible = true,
}) {
  if (!visible) return null;
  return (
    <section className="td-forecast" aria-label="Wave forecast">
      <h2>Wave {waveNumber} forecast</h2>
      {pressure && <p className="td-pressure"><strong>{pressure.name}</strong> {pressure.detail}</p>}
      <ul>
        {entries.map(({ type, label, count }) => <li key={type}><span>{label}</span><span>×{count}</span></li>)}
      </ul>
      <p>{advice}</p>
      <div className="td-rewards">
        <span>{bonusGold} gold on clear</span>
        {cleanBonus > 0 && <span>+{cleanBonus} with no leaks</span>}
      </div>
    </section>
  );
}
