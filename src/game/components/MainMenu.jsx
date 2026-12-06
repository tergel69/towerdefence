import React, { useEffect, useRef, useState } from 'react';
import { PATH_VARIATIONS } from '../constants';
import { loadProgression } from '../system/saveSystem';
import ChallengeCard from './ChallengeCard';
import DifficultySelector from './DifficultySelector';
import LeaderboardPanel from './LeaderboardPanel';
import MetaUpgradePanel from './MetaUpgradePanel';

function FieldMap() {
  const map = useRef(null);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test') return;
    const ctx = map.current?.getContext('2d');
    if (!ctx) return;

    const width = 720;
    const height = 504;
    const cell = width / 20;
    const route = PATH_VARIATIONS.scurve;
    const coordinate = (point) => (point + 0.5) * cell;
    ctx.fillStyle = '#20332d';
    ctx.fillRect(0, 0, width, height);

    for (let row = 0; row < 14; row++) {
      for (let col = 0; col < 20; col++) {
        const contour = Math.sin(col * 0.74 + row * 0.25) + Math.cos(row * 0.82 - col * 0.19);
        ctx.fillStyle = contour > 0.9 ? '#294139' : contour < -0.6 ? '#243a32' : '#263c34';
        ctx.fillRect(col * cell, row * cell, cell - 1, cell - 1);
        if (contour > 0.65 && (col * 31 + row * 13) % 9 < 5) {
          ctx.fillStyle = '#416351';
          ctx.beginPath();
          ctx.moveTo(coordinate(col), coordinate(row) - 8);
          ctx.lineTo(coordinate(col) - 6, coordinate(row) + 4);
          ctx.lineTo(coordinate(col) + 6, coordinate(row) + 4);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    for (const [color, lineWidth] of [['#13251f', 30], ['#836e4f', 24], ['#ad9469', 18]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      route.forEach(([col, row], index) => {
        if (index === 0) ctx.moveTo(0, coordinate(row));
        ctx.lineTo(coordinate(col), coordinate(row));
      });
      ctx.lineTo(width, coordinate(route[route.length - 1][1]));
      ctx.stroke();
    }

    ctx.strokeStyle = '#e9c486';
    ctx.lineWidth = 1;
    for (const [col, row] of [[5, 5], [7, 8], [12, 8], [14, 6]]) {
      const x = coordinate(col);
      const y = coordinate(row);
      ctx.beginPath();
      ctx.arc(x, y, 44, 0, Math.PI * 2);
      ctx.globalAlpha = 0.36;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#143029';
      ctx.fillRect(x - 12, y - 12, 24, 24);
      ctx.strokeRect(x - 12, y - 12, 24, 24);
      ctx.fillStyle = '#edce96';
      ctx.fillRect(x - 4, y - 4, 8, 8);
    }

    const [lastCol, lastRow] = route[route.length - 1];
    const x = coordinate(lastCol);
    const y = coordinate(lastRow);
    ctx.fillStyle = '#e7bf78';
    ctx.fillRect(x - 13, y - 17, 26, 34);
    ctx.fillStyle = '#253e34';
    ctx.fillRect(x - 6, y - 8, 12, 16);
  }, []);

  return (
    <figure className="td-atlas">
      <canvas ref={map} width={720} height={504} role="img" aria-label="Blitz route with four suggested tower positions" />
      <figcaption><span>Blitz field</span><span>Forest switchback</span></figcaption>
    </figure>
  );
}

function Mode({ title, detail, action, children }) {
  return (
    <div className="td-mode">
      <button type="button" className="td-mode-entry" onClick={action}>
        <span><strong>{title}</strong><small>{detail}</small></span>
        <span className="td-arrow" aria-hidden="true">↗</span>
      </button>
      {children}
    </div>
  );
}

export default function MainMenu({
  hasSaveGame, onStartNewGame, onStartArcade, onStartEndless, onContinue,
  onOpenSettings, onEnterWorldSelect, onStartChallenge, stats,
  difficulty = 'normal', onDifficultyChange,
}) {
  const [panel, setPanel] = useState(null);
  const progression = loadProgression();
  const close = () => setPanel(null);

  return (
    <main className="td-menu">
      <header className="td-masthead">
        <span className="td-game-name">Tower Defense</span>
        <nav className="td-nav" aria-label="Game options">
          <button type="button" onClick={() => setPanel('difficulty')}>Difficulty <span>{difficulty}</span></button>
          <button type="button" onClick={onOpenSettings}>Settings</button>
        </nav>
      </header>
      <div className="td-menu-layout">
        <section className="td-menu-content" aria-label="Choose a game mode">
          <h1>Last Outpost</h1>
          <p className="td-lede">Build at the bends. Upgrade between waves. Hold the route.</p>
          {hasSaveGame && <button type="button" className="td-primary td-resume" onClick={onContinue}>Continue saved run</button>}
          <div className="td-mode-list">
            <Mode title="Campaign" detail="Clear authored maps and unlock new regions." action={onEnterWorldSelect}>
              <button className="td-training" type="button" onClick={onStartNewGame}>Training mission</button>
            </Mode>
            <Mode title="Blitz" detail="Six fast waves on one route. The last wave has a boss." action={onStartArcade} />
            <Mode title="Endless" detail="Build for changing threats and beat your best wave." action={onStartEndless} />
          </div>
        </section>
        <FieldMap />
      </div>
      <div className="td-menu-bottom">
        <nav className="td-nav" aria-label="Progress">
          <button type="button" onClick={() => setPanel('leaderboard')}>Endless records</button>
          <button type="button" onClick={() => setPanel('upgrades')}>Upgrades <span>{progression?.totalStars || 0} stars</span></button>
        </nav>
        {onStartChallenge && <details className="td-daily"><summary>Daily challenge</summary><ChallengeCard onStartChallenge={onStartChallenge} /></details>}
      </div>
      {panel === 'leaderboard' && <LeaderboardPanel onClose={close} />}
      {panel === 'upgrades' && <MetaUpgradePanel onClose={close} currentGold={stats?.maxGold || 0} onPurchase={close} />}
      {panel === 'difficulty' && <DifficultySelector onSelect={onDifficultyChange} onClose={close} currentDifficulty={difficulty} />}
    </main>
  );
}
