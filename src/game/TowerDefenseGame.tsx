import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { arcadeWaves, getCampaignClearBonus, getCheckpointWave, getEndlessPressure, getThreatAdvice, getWaveRest } from './system/matchProfiles';

import {
  TILE_SIZE,
  COLS,
  ROWS,
  TOWER_DEFS,
  ENEMY_DEFS,
  PATH_TILES,
  PATH_VARIATIONS,
  STARTING_MONEY,
  STARTING_HEALTH,
  SELL_REFUND_PCT,
  WAVES,
  generateWave,
  WORLDS,
  LEVELS,
  getUnlockedCategories,
  calculateEnemyStats,
  initRandomPathForGame,
  resetDefaultPathForGame,
  setPathForGame,
} from './constants';

import { useCanvas } from './hooks/useCanvas';
import { renderFrame } from './rendering/canvasRenderer';
import { createOffscreenLayers } from './rendering/offscreenLayers';
import { getTextSizeMultiplier } from './utils/accessibility';

import { canBuyTowerBranches, createTower, getUpgradeCost, getTowerStats, upgradeTower, getSellValue } from './system/towerSystem';

import { createSpatialGrid, rebuildGrid, queryRadius } from './system/spatialGrid';

import { createEnemy, updateEnemies } from './system/enemySystem';
import { updateProjectiles } from './system/projectileSystem';
import {
  emitImpactSpark,
  emitPlacementBurst,
  emitUpgradeBurst,
  emitWaveConfetti,
  emitShockwave,
  updateParticles,
} from './system/particleSystem';
import { triggerShake, updateShake, SHAKE_PRESETS } from './system/screenShake';
import {
  createComboTracker,
  registerKill,
  updateCombo,
  getComboDisplay,
} from './system/comboSystem';
import { evaluateAchievements } from './system/achievementSystem';
import {
  getDailyChallenge,
  validateChallenge,
  checkAndClaimChallengeReward,
  recordChallengeAttempt,
  getDifficultyColor,
} from './system/challengeSystem';
import {
  loadSettings,
  loadStats,
  loadGameState,
  saveGameState,
  saveStats,
  checkAndUnlockAchievements,
  clearSavedGame,
  saveSettings,
  loadProgression,
  getWorldsWithStatus,
  getLevelsWithStatus,
  isWorldUnlocked,
  isLevelUnlocked,
  completeLevel,
  getMetaUpgradeBonuses,
} from './system/saveSystem';
import { updateEndlessRecordName, updateEndlessScore } from './system/leaderboardSystem';
import {
  initAudio,
  resumeAudio,
  setMasterVolume,
  setMusicVolume,
  setSfxVolume,
  setMusicIntensity,
  playSfx,
  startMusic,
  stopMusic,
} from './system/audioSystem';

import {
  createWeatherState,
  updateWeather,
  getWeatherEffects,
  WEATHER_DEFS,
} from './system/weatherSystem';

import {
  detectActiveSynergies,
  getTowerSynergyModifiers,
  getSynergyVisuals,
  applySynergyBehavioralEffects,
} from './system/synergySystem';

import {
  createCommanderState,
  updateCommander,
  getActiveCommanderEffects,
} from './system/commanderSystem';

import {
  determineEventWave,
  applyEventWaveModifiers,
  calculateEventRewards,
  setCurrentEventWave,
} from './system/eventSystem';

import {
  checkMidWaveEvent,
  updateActiveEvents,
  createActiveEvent,
} from './system/midWaveEventSystem';

import { createTerrainState, applyTerrainEffects } from './system/terrainSystem';

import {
  createSkillTreeState,
  getSkillModifiers,
  handleChainLightningOnKill,
  handleBlackHoleOnKill,
  checkTimeWarpShot,
} from './system/skillTreeSystem';

import {
  createSupportBuffState,
  updateSupportBuffs,
  applySupportBuffsToTower,
} from './system/supportBuffSystem';

import TowerUpgradePanel from './components/TowerUpgradePanel';
import BranchingUpgradePanel from './components/BranchingUpgradePanel';
import EventWaveBanner from './components/EventWaveBanner';
import ActiveBonusesHUD from './components/ActiveBonusesHUD';
import WavePreview from './components/WavePreview';
import TowerTooltip from './components/TowerTooltip';
import AchievementPopup from './components/AchievementPopup';
import SettingsModal from './components/SettingsModal';
import MainMenu from './components/MainMenu';
import TutorialOverlay from './components/TutorialOverlay';
import ResultsScreen from './components/ResultsScreen';
import KillFeed from './components/KillFeed';

interface HoverTile {
  c: number;
  r: number;
  valid: boolean;
}

interface SpawnEntry {
  type: string;
  delay: number;
  hpScale: number;
  speedScale: number;
  rewardMultiplier?: number;
  regenRate?: number;
  isBoss?: boolean;
  _timer?: number;
}

interface GameState {
  money: number;
  lives: number;
  score: number;
  wave: number;
  waveActive: boolean;
  waveSpawnQueue: SpawnEntry[];
  towers: Array<any>;
  enemies: Array<any>;
  projectiles: Array<any>;
  particles: Array<any>;
  paused: boolean;
  gameOver: boolean;
  victory: boolean;
  selectedTower: string;
  selectedWorld?: keyof typeof WORLDS | null;
  selectedLevel?: number | null;
  gameMode?: GameMode;
  placedTiles: Set<string>;
  _hoverTile?: HoverTile;
}

type GameMode = 'campaign' | 'arcade' | 'endless' | 'challenge';

const CANVAS_W = COLS * TILE_SIZE;
const CANVAS_H = ROWS * TILE_SIZE;
const GRID_W = COLS * TILE_SIZE;
const GRID_H = ROWS * TILE_SIZE;
const START_WAVE_BONUS_BASE = 30;

const getLevelForWorld = (worldId: keyof typeof WORLDS | string, levelNum: number | null) => {
  if (!levelNum) return null;
  const worldLevels = LEVELS[worldId as keyof typeof LEVELS] as Record<number, any> | undefined;
  return worldLevels?.[levelNum] || null;
};

const applyPathForMode = (
  gameMode: GameMode,
  worldId: string,
  levelNum: number | null
) => {
  if (gameMode === 'arcade') {
    setPathForGame(PATH_VARIATIONS.scurve);
    return;
  }
  if (gameMode !== 'campaign') {
    initRandomPathForGame();
    return;
  }

  const levelDef = levelNum ? getLevelForWorld(worldId, levelNum) : null;
  const pathType = levelDef?.pathType;
  const pathWaypoints = pathType ? PATH_VARIATIONS[pathType as keyof typeof PATH_VARIATIONS] : null;

  if (!setPathForGame(pathWaypoints || [])) {
    resetDefaultPathForGame();
  }
};

let nextId = 1;
const uid = () => nextId++;

function lerpAngle(a: number, b: number, t: number) {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const createInitialState = (): GameState => ({
  money: STARTING_MONEY,
  lives: STARTING_HEALTH,
  score: 0,
  wave: 0,
  waveActive: false,
  waveSpawnQueue: [],
  towers: [],
  enemies: [],
  projectiles: [],
  particles: [],
  paused: false,
  gameOver: false,
  victory: false,
  selectedTower: 'basic',
  selectedWorld: 'forest',
  selectedLevel: 1,
  gameMode: 'campaign',
  placedTiles: new Set<string>(),
});

const buildWaveQueue = (
  waveNumber: number,
  worldId: string = 'forest',
  gameMode: GameMode = 'campaign',
  levelNum: number | null = null,
  difficulty: string = 'normal'
): SpawnEntry[] => {
  const levelDef = gameMode === 'campaign' && levelNum ? getLevelForWorld(worldId, levelNum) : null;
  const pressure = gameMode === 'endless' ? getEndlessPressure(waveNumber) : null;
  const standardWave = waveNumber <= WAVES.length ? WAVES[waveNumber - 1] : generateWave(waveNumber);
  const groups = gameMode === 'arcade' ? arcadeWaves[waveNumber - 1] || [] : levelDef?.waves?.[waveNumber - 1] || standardWave;
  const waveDef = pressure ? [pressure.group, ...groups] : groups;

  // Apply difficulty modifiers
  const difficultyMods = {
    easy: { enemyHpMultiplier: 0.7, enemySpeedMultiplier: 0.85, goldMultiplier: 1.3 },
    normal: { enemyHpMultiplier: 1.0, enemySpeedMultiplier: 1.0, goldMultiplier: 1.0 },
    hard: { enemyHpMultiplier: 1.5, enemySpeedMultiplier: 1.2, goldMultiplier: 0.8 },
  };
  const diff = difficultyMods[difficulty as keyof typeof difficultyMods] || difficultyMods.normal;

  let cumulativeDelay = 0;
  const queue: SpawnEntry[] = [];

  for (const group of waveDef) {
    const groupDelay = group.delay ?? 0;
    let spawnDelay = Math.max(cumulativeDelay, groupDelay);
    for (let i = 0; i < group.count; i++) {
      const enemyDef =
        (ENEMY_DEFS as Record<string, any>)[group.type] ||
        (ENEMY_DEFS as Record<string, any>).normal;
      const isBoss = !!enemyDef?.isBoss || group.type === 'boss';
      const stats = calculateEnemyStats(
        enemyDef,
        waveNumber,
        worldId,
        isBoss,
        gameMode === 'endless'
      );

      queue.push({
        type: group.type,
        delay: spawnDelay,
        hpScale:
          Math.max(0.1, stats.hp / Math.max(1, enemyDef.hp)) *
          (group.hpMultiplier || 1) *
          diff.enemyHpMultiplier * (levelDef?.hpMultiplier || 1),
        speedScale:
          Math.max(0.1, stats.speed / Math.max(1, enemyDef.speed)) *
          (group.speedMultiplier || 1) *
          diff.enemySpeedMultiplier * (levelDef?.speedMultiplier || 1),
        rewardMultiplier: Math.max(
          0.1,
          (stats.reward / Math.max(1, enemyDef.reward)) *
            (group.rewardMultiplier || 1) *
            diff.goldMultiplier * (levelDef?.rewardMultiplier || 1)
        ),
        regenRate: group.regenRate || 0,
        isBoss,
      });
      spawnDelay += group.interval || 0;
    }
    cumulativeDelay = spawnDelay;
  }

  if (gameMode !== 'arcade' && waveNumber % 5 === 0 && !queue.some((entry) => entry.isBoss)) {
    queue.push({
      type: 'boss',
      delay: cumulativeDelay + 1.25,
      hpScale: 1 + (waveNumber - 1) * 0.22,
      speedScale: 1 + (waveNumber - 1) * 0.02,
      isBoss: true,
    });
  }

  return queue;
};

const createSessionStats = () => ({
  wave: 0,
  enemiesKilled: 0,
  bossesKilled: 0,
  goldEarned: 0,
  towersBuilt: 0,
  towersSold: 0,
  damageDealt: 0,
  score: 0,
  timeSeconds: 0,
  wavesWithoutDamage: 0,
});

const summarizeWave = (
  entries: SpawnEntry[]
): Array<{ type: string; count: number; label: string }> => {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    counts.set(entry.type, (counts.get(entry.type) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([type, count]) => ({
    type,
    count,
    label: ENEMY_DEFS[type as keyof typeof ENEMY_DEFS]?.label || type,
  }));
};

export default function TowerDefenseGame() {
  const { canvasRef } = useCanvas();

  // 🔧 FIX: Initialize canvas as ready - context will be validated in render loop
  const [canvasReady, setCanvasReady] = useState(true);
  const [settings, setSettings] = useState(() => loadSettings());
  const [persistentStats, setPersistentStats] = useState(() => loadStats());
  const [isMobile, setIsMobile] = useState(false);
  const keyboardTile = useRef({ col: 1, row: 1 });
  const [pace, setPace] = useState(1);
  const [showPauseMenu, setShowPauseMenu] = useState(false);

  const stateRef = useRef<GameState>(createInitialState());
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const sessionStatsRef = useRef(createSessionStats());
  const waveDamageTakenRef = useRef<number>(0);
  const endlessRecordId = useRef<string | null>(null);
  const nextWaveDelayRef = useRef<number>(0);
  const shakeStackRef = useRef<Array<any>>([]);
  const shakeOffsetRef = useRef({ offsetX: 0, offsetY: 0 });
  const slowMoRef = useRef<{ remaining: number; factor: number }>({ remaining: 0, factor: 1 });
  const comboRef = useRef(createComboTracker());
  const weatherRef = useRef(createWeatherState('forest'));
  const dayNightRef = useRef<{ phase: 'day' | 'night'; waveCount: number }>({
    phase: 'day',
    waveCount: 0,
  });
  const cameraRef = useRef<{
    zoom: number;
    targetX: number;
    targetY: number;
    currentX: number;
    currentY: number;
    active: boolean;
    duration: number;
    elapsed: number;
  }>({
    zoom: 1,
    targetX: 0,
    targetY: 0,
    currentX: 0,
    currentY: 0,
    active: false,
    duration: 0,
    elapsed: 0,
  });

  // Spatial grid for optimized enemy queries
  const spatialGridRef = useRef(createSpatialGrid(GRID_W, GRID_H));

  // Offscreen canvas layers for performance (grid + path drawn once, blitted each frame)
  const offscreenLayersRef = useRef<ReturnType<typeof createOffscreenLayers> | null>(null);

  // Commander abilities state
  const commanderRef = useRef(createCommanderState());

  // Mid-wave event state
  const midWaveEventsRef = useRef<Array<any>>([]);

  // Dynamic terrain state
  const terrainRef = useRef(createTerrainState());

  // In-match skill tree state
  const skillTreeRef = useRef(createSkillTreeState());

  // Support tower buff state
  const supportBuffRef = useRef(createSupportBuffState());

  // Daily challenge tracking state
  const challengeStartTimeRef = useRef<number>(0);
  const challengeGoldSpentRef = useRef<number>(0);
  const challengeTowerTypesRef = useRef<Set<string>>(new Set());
  const challengeValidatedRef = useRef<boolean>(false);

  const [ui, setUi] = useState(() => ({
    money: STARTING_MONEY,
    lives: STARTING_HEALTH,
    score: 0,
    wave: 0,
    paused: false,
    gameOver: false,
    victory: false,
    waveActive: false,
    rest: 0,
  }));
  const [selectedTower, setSelectedTower] = useState('basic');
  const [showSettings, setShowSettings] = useState(false);
  const selectedTowerRef = useRef(selectedTower);
  const [selectedTowerId, setSelectedTowerId] = useState<number | null>(null);
  const [showBranchingUpgrades, setShowBranchingUpgrades] = useState(false);
  const [currentEventWave, setCurrentEventWaveState] = useState<any>(null);
  const [midWaveEventBanner, setMidWaveEventBanner] = useState<{
    name: string;
    icon: string;
    duration: number;
  } | null>(null);
  const [hoveredTowerId, setHoveredTowerId] = useState<string | null>(null);
  const [achievementPopup, setAchievementPopup] = useState<{
    name: string;
    description: string;
    icon?: string;
    reward?: number;
  } | null>(null);
  const [challengePopup, setChallengePopup] = useState<{
    name: string;
    description: string;
    reward: number;
  } | null>(null);
  const [killFeedTick, setKillFeedTick] = useState(0);

  useEffect(() => {
    if (!achievementPopup) return;
    const timer = window.setTimeout(() => setAchievementPopup(null), 3500);
    return () => window.clearTimeout(timer);
  }, [achievementPopup]);

  useEffect(() => {
    if (!challengePopup) return;
    const timer = window.setTimeout(() => setChallengePopup(null), 4000);
    return () => window.clearTimeout(timer);
  }, [challengePopup]);

  // Game flow state - 🔧 FIX: Ensure proper initialization
  const [gameState, setGameState] = useState<
    'menu' | 'worldSelect' | 'levelSelect' | 'playing' | 'gameover'
  >('menu');
  const [showTutorial, setShowTutorial] = useState(false);
  const [sessionStats, setSessionStats] = useState(() => createSessionStats());
  const [gameMode, setGameMode] = useState<GameMode>('campaign');

  // World and level selection state
  const [selectedWorld, setSelectedWorld] = useState<keyof typeof WORLDS | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [worldsData, setWorldsData] = useState<any[]>([]);
  const [levelsData, setLevelsData] = useState<any[]>([]);
  // Progression state for tower/enemy unlocks
  const [progression] = useState<any>(() => loadProgression());

  // Player name for leaderboard (persists in localStorage)
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('towerDefense_playerName') || '';
    } catch {
      return '';
    }
  });

  // Difficulty state
  const [difficulty, setDifficulty] = useState<string>(() => {
    try {
      return localStorage.getItem('towerDefense_difficulty') || 'normal';
    } catch {
      return 'normal';
    }
  });

  const handleDifficultyChange = useCallback((newDifficulty: string) => {
    setDifficulty(newDifficulty);
    try {
      localStorage.setItem('towerDefense_difficulty', newDifficulty);
    } catch {}
  }, []);

  // 🔧 FIX: Load settings on mount
  useEffect(() => {
    const initialSettings = loadSettings();
    setMasterVolume(initialSettings.masterVolume);
    setMusicVolume(initialSettings.musicVolume);
    setSfxVolume(initialSettings.sfxVolume);
    setShowTutorial(!initialSettings.tutorialCompleted);
    setIsMobile(window.innerWidth < 980);
    const handleResize = () => setIsMobile(window.innerWidth < 980);
    window.addEventListener('resize', handleResize);

    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Load world data when entering world select
  useEffect(() => {
    if (gameState === 'worldSelect' || gameState === 'levelSelect') {
      const worlds = getWorldsWithStatus();
      setWorldsData(worlds);
    }
  }, [gameState]);

  // Load level data when entering level select or changing world
  useEffect(() => {
    if (gameState === 'levelSelect' && selectedWorld) {
      const levels = getLevelsWithStatus(selectedWorld);
      setLevelsData(levels);
    }
  }, [gameState, selectedWorld]);

  useEffect(() => {
    setMasterVolume(settings.masterVolume);
    setMusicVolume(settings.musicVolume);
    setSfxVolume(settings.sfxVolume);
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    setPersistentStats(loadStats());
  }, []);

  // 🔧 FIX: Update selectedTowerRef when state changes
  useEffect(() => {
    selectedTowerRef.current = selectedTower;
    stateRef.current.selectedTower = selectedTower;
  }, [selectedTower]);

  useEffect(() => {
    stateRef.current.selectedWorld = selectedWorld;
  }, [selectedWorld]);

  useEffect(() => {
    stateRef.current.selectedLevel = selectedLevel;
  }, [selectedLevel]);

  useEffect(() => {
    stateRef.current.gameMode = gameMode;
  }, [gameMode]);

  // 🔧 FIX: Sync canvas ready state once the game screen is actually mounted
  useEffect(() => {
    if (gameState !== 'playing') {
      setCanvasReady(true);
      return;
    }

    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      const ready = !!ctx;
      setCanvasReady(ready);
    }
  }, [gameState, canvasRef]);

  const syncUi = useCallback(() => {
    const s = stateRef.current;
    const next = {
      money: s.money,
      lives: s.lives,
      score: s.score,
      wave: s.wave,
      paused: s.paused,
      gameOver: s.gameOver,
      victory: s.victory,
      waveActive: s.waveActive,
      rest: Math.ceil(nextWaveDelayRef.current),
    };
    setUi((current) => current.money === next.money && current.lives === next.lives && current.score === next.score &&
      current.wave === next.wave && current.paused === next.paused && current.gameOver === next.gameOver &&
      current.victory === next.victory && current.waveActive === next.waveActive && current.rest === next.rest
      ? current : next);
  }, []);

  const syncPersistentStats = useCallback((updater: (current: any) => any) => {
    const current = loadStats();
    const next = updater(current);
    saveStats(next);
    setPersistentStats(next);
    return next;
  }, []);

  const commitSessionStats = useCallback(
    (updates: Partial<ReturnType<typeof createSessionStats>>) => {
      sessionStatsRef.current = { ...sessionStatsRef.current, ...updates };
      setSessionStats(sessionStatsRef.current);
    },
    []
  );

  // Daily challenge helpers
  const initChallengeTracking = useCallback(() => {
    challengeStartTimeRef.current = Date.now();
    challengeGoldSpentRef.current = 0;
    challengeTowerTypesRef.current = new Set();
    challengeValidatedRef.current = false;
  }, []);

  const validateAndAwardChallenge = useCallback(
    (gameOverState: 'victory' | 'defeat') => {
      if (gameMode !== 'challenge' || challengeValidatedRef.current) return;
      challengeValidatedRef.current = true;

      const dailyChallenge = getDailyChallenge();
      if (!dailyChallenge) return;

      const s = stateRef.current;
      const startTime = challengeStartTimeRef.current;
      const goldSpent = challengeGoldSpentRef.current;
      const towerTypes = Array.from(challengeTowerTypesRef.current);
      const wavesWithoutDamage = sessionStatsRef.current.wavesWithoutDamage || 0;

      const validationData: Record<string, any> = {
        gameState: s,
        startTime,
        startMoney: STARTING_MONEY,
        spentAmount: goldSpent,
        wavesWithoutDamage,
        towerTypes,
        towerElements: towerTypes.map((type) => {
          const def = TOWER_DEFS[type as keyof typeof TOWER_DEFS];
          return (def as any)?.world || null;
        }),
      };

      const isCompleted = validateChallenge(dailyChallenge.id, validationData);

      if (isCompleted) {
        const result = checkAndClaimChallengeReward(dailyChallenge.id);
        if (result.claimed && result.reward !== undefined) {
          s.money += result.reward;
          setChallengePopup({
            name: dailyChallenge.name,
            description: dailyChallenge.description,
            reward: result.reward,
          });
          playSfx('wave_complete', { volume: 0.7 });
        }
      } else if (gameOverState === 'defeat') {
        recordChallengeAttempt();
      }
    },
    [gameMode]
  );

  // Check challenge progress during the game (mid-game feedback)
  const checkChallengeProgress = useCallback(() => {
    if (gameMode !== 'challenge') return;
    // Challenge progress feedback removed (was console.log only)
  }, [gameMode]);

  const saveProgress = useCallback(() => {
    const state = stateRef.current;
    if (state.waveActive || state.gameOver) return;
    saveGameState(state, sessionStatsRef.current);
  }, []);

  const hydrateSavedGame = useCallback(
    (saved: any) => {
      const next = createInitialState();
      next.money = saved.money ?? STARTING_MONEY;
      next.lives = saved.lives ?? STARTING_HEALTH;
      next.score = saved.score ?? 0;
      next.wave = getCheckpointWave(saved.wave, !!saved.waveActive);
      next.selectedTower = saved.selectedTower || 'basic';
      next.selectedWorld = saved.selectedWorld || 'forest';
      next.selectedLevel = saved.selectedLevel ?? null;
      next.gameMode = ['campaign', 'arcade', 'endless', 'challenge'].includes(saved.gameMode) ? saved.gameMode : 'campaign';
      next.placedTiles = new Set<string>(saved.placedTiles || []);
      next.towers = (saved.towers || []).map((tower: any) => {
        const placed = createTower(tower.defId || tower.type || 'basic', tower.col, tower.row);
        placed.id = tower.id;
        placed.level = tower.level || 0;
        placed.branches = tower.branches || {};
        placed.x = tower.x ?? placed.x;
        placed.y = tower.y ?? placed.y;
        return placed;
      });
      stateRef.current = next;
      nextWaveDelayRef.current = 0;
      lastTimeRef.current = null;
      const defaults = createSessionStats();
      for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
        const value = saved.session?.[key];
        if (Number.isFinite(value) && value >= 0) defaults[key] = value;
      }
      sessionStatsRef.current = { ...defaults, wave: next.wave, score: next.score };
      setSessionStats(sessionStatsRef.current);
      nextId = Math.max(0, ...next.towers.map((tower) => tower.id || 0)) + 1;
      if (Array.isArray(saved.pathWaypoints) && saved.pathWaypoints.length >= 2) {
        setPathForGame(saved.pathWaypoints);
      } else {
        applyPathForMode(
          next.gameMode || 'campaign',
          next.selectedWorld || 'forest',
          next.selectedLevel ?? null
        );
      }
      offscreenLayersRef.current = createOffscreenLayers(next.selectedWorld || 'forest');
      setSelectedTower(next.selectedTower);
      setSelectedWorld(next.selectedWorld || null);
      setSelectedLevel(next.selectedLevel ?? null);
      setGameMode(next.gameMode || 'campaign');
      setSelectedTowerId(null);
      setShowBranchingUpgrades(false);
      setShowPauseMenu(false);
      setCurrentEventWave(null);
      setCurrentEventWaveState(null);
      midWaveEventsRef.current = [];
      setMidWaveEventBanner(null);
      weatherRef.current = createWeatherState(next.selectedWorld || 'forest');
      shakeStackRef.current = [];
      shakeOffsetRef.current = { offsetX: 0, offsetY: 0 };
      slowMoRef.current = { remaining: 0, factor: 1 };
      comboRef.current = createComboTracker();
      commanderRef.current = createCommanderState();
      terrainRef.current = createTerrainState();
      skillTreeRef.current = createSkillTreeState();
      supportBuffRef.current = createSupportBuffState();
      syncUi();
      saveProgress();
    },
    [saveProgress, syncUi]
  );

  const startWave = useCallback(() => {
    const s = stateRef.current;
    if (s.waveActive || s.gameOver || s.paused) return;
    const activeWorld = s.selectedWorld || selectedWorld || 'forest';
    const activeLevel = s.selectedLevel ?? selectedLevel ?? null;
    if (gameMode === 'arcade' && s.wave >= arcadeWaves.length) return;

    // Initialize challenge tracking on first wave
    if (gameMode === 'challenge' && s.wave === 0) {
      initChallengeTracking();
    }

    saveProgress();
    s.wave += 1;
    s.waveActive = true;

    // Build base wave queue
    let waveSpawnQueue = buildWaveQueue(s.wave, activeWorld, gameMode, activeLevel, difficulty);

    // Determine if this is an event wave
    const eventWave = determineEventWave(s.wave, {
      eventChance: gameMode === 'endless' ? 1.2 : 1.0,
      disableEvents: gameMode === 'challenge' || gameMode === 'arcade',
    });

    if (eventWave) {
      // Apply event wave modifiers
      waveSpawnQueue = applyEventWaveModifiers(waveSpawnQueue, eventWave);
      setCurrentEventWave(eventWave);
      setCurrentEventWaveState(eventWave);
    } else {
      setCurrentEventWave(null);
      setCurrentEventWaveState(null);
    }

    // Check for mid-wave event
    const midWaveEvent = gameMode === 'arcade' || gameMode === 'challenge' ? null : checkMidWaveEvent(s.wave, 1.0);
    if (midWaveEvent) {
      const activeEvent = createActiveEvent(midWaveEvent);
      midWaveEventsRef.current.push(activeEvent);
      // Trigger the event
      if (midWaveEvent.trigger) {
        midWaveEvent.trigger(s, (type: string, hpScale: number, speedScale: number) => {
          return createEnemy(type, hpScale, speedScale);
        });
      }
      setMidWaveEventBanner({
        name: midWaveEvent.name,
        icon: midWaveEvent.icon,
        duration: midWaveEvent.duration,
      });
    }

    s.waveSpawnQueue = waveSpawnQueue;
    s.waveSpawnQueue.forEach((entry) => {
      entry._timer = entry.delay;
    });
    waveDamageTakenRef.current = 0;
    nextWaveDelayRef.current = 0;
    playSfx('wave_start', { volume: 0.8 });
    if (waveSpawnQueue.some((entry) => entry.isBoss)) {
      playSfx('boss_appear', { volume: 0.65 });
      setMusicIntensity('intense');
    } else {
      const weather = weatherRef.current;
      const weatherDef = (WEATHER_DEFS as any)[weather.current];
      if (weatherDef && weatherDef.effects.towerDamageMultiplier) {
        setMusicIntensity('intense');
      } else {
        setMusicIntensity('normal');
      }
    }
    syncUi();
  }, [
    gameMode,
    initChallengeTracking,
    saveProgress,
    selectedLevel,
    selectedWorld,
    syncUi,
    difficulty,
  ]);

  const update = useCallback(
    (dt: number) => {
      const s = stateRef.current;

      if (gameState !== 'playing' || s.paused || s.gameOver) return;

      // Apply slow-motion time dilation
      if (slowMoRef.current.remaining > 0) {
        dt *= slowMoRef.current.factor;
        slowMoRef.current.remaining -= dt / slowMoRef.current.factor;
        if (slowMoRef.current.remaining <= 0) {
          slowMoRef.current.factor = 1;
          slowMoRef.current.remaining = 0;
        }
      }

      sessionStatsRef.current.timeSeconds += dt;

      if (s.waveActive && s.waveSpawnQueue.length > 0) {
        s.waveSpawnQueue = s.waveSpawnQueue.filter((entry) => {
          if (entry._timer === undefined) entry._timer = entry.delay;
          entry._timer -= dt;
          if (entry._timer <= 0) {
            // Spawn enemy with all scaling properties
            const enemy = createEnemy(entry.type, entry.hpScale, entry.speedScale);
            enemy.id = uid();
            enemy.spawnTime = performance.now() / 1000;

            // Apply additional scaling from wave
            if (entry.rewardMultiplier) {
              enemy.reward = Math.floor(enemy.reward * entry.rewardMultiplier);
            }
            if (entry.regenRate) {
              enemy.regenRate = entry.regenRate;
              enemy.regenCooldown = 0;
            }

            stateRef.current.enemies.push(enemy);
            return false;
          }
          return true;
        });
      }

      // Update weather and extract effects before tower update
      const weatherResult = updateWeather(weatherRef.current, dt, s.wave);
      if (weatherResult.changed) {
        triggerShake(
          shakeStackRef.current,
          SHAKE_PRESETS.weatherChange.intensity,
          SHAKE_PRESETS.weatherChange.duration
        );
        setMusicIntensity('normal');
      }
      const currentWeatherEffects = getWeatherEffects(weatherRef.current);

      // Update day/night cycle (changes every 3 waves)
      const dn = dayNightRef.current;
      if (s.wave > 0 && s.wave !== dn.waveCount) {
        dn.waveCount = s.wave;
        if (s.wave % 3 === 0 && dn.phase === 'day') {
          dn.phase = 'night';
        } else if (s.wave % 3 === 1 && dn.phase === 'night') {
          dn.phase = 'day';
        }
      }

      // Rebuild spatial grid for tower targeting
      rebuildGrid(spatialGridRef.current, s.enemies);

      // Apply terrain effects to enemies (speed, damage, stun, push)
      // This must happen BEFORE updateEnemies so speed modifiers affect movement
      applyTerrainEffects(terrainRef.current, s.enemies, dt, s.particles);

      // Update support tower buffs
      updateSupportBuffs(supportBuffRef.current, s.towers, dt);

      // Apply skill tree modifiers to tower update
      const skillModifiers = getSkillModifiers(skillTreeRef.current) as Record<string, number>;

      // Get commander effects before tower update
      const commanderEffects = getActiveCommanderEffects(commanderRef.current) as Record<
        string,
        number
      >;

      updateTowersLikeLoop(
        s,
        dt,
        currentWeatherEffects,
        commanderEffects,
        spatialGridRef.current,
        skillModifiers,
        skillTreeRef.current,
        supportBuffRef.current
      );
      const projectileResult = updateProjectiles(s.projectiles, s.enemies, dt, s.particles) as any;

      const enemyResult = updateEnemies(s.enemies, dt, s.particles) as any;
      const { moneyEarned, healthLost, enemiesKilled, bossesKilled, deadEnemies } = enemyResult;

      // Apply synergy behavioral effects (freeze chain, elemental burst, tank taunt, etc.)
      const activeSynergies = (s as any).activeSynergies || [];
      if (activeSynergies.length > 0) {
        applySynergyBehavioralEffects(
          activeSynergies,
          {
            towers: s.towers,
            enemies: s.enemies,
            projectiles: s.projectiles,
            particles: s.particles,
          },
          dt,
          s.particles
        );
      }

      // Reset terrain speed multipliers after enemy movement (clean up for next frame)
      for (const enemy of s.enemies) {
        delete enemy._terrainSpeedMultiplier;
      }

      // Register kills in combo system + apply skill tree on-kill effects
      const now = performance.now() / 1000;
      if (deadEnemies && deadEnemies.length > 0) {
        for (const deadEnemy of deadEnemies) {
          registerKill(comboRef.current, deadEnemy, deadEnemy.reward || 15, now);

          // Chain lightning skill effect
          handleChainLightningOnKill(
            deadEnemy,
            s.enemies,
            s.projectiles,
            s.particles,
            skillTreeRef.current
          );

          // Black hole skill effect
          handleBlackHoleOnKill(deadEnemy, s.enemies, s.particles, skillTreeRef.current);
        }
        setKillFeedTick((t) => t + 1);
      }

      // Screen shake on boss kills + slow-motion + kill camera
      if (bossesKilled > 0) {
        triggerShake(
          shakeStackRef.current,
          SHAKE_PRESETS.bossKill.intensity,
          SHAKE_PRESETS.bossKill.duration
        );
        slowMoRef.current = { remaining: 0.8, factor: 0.2 }; // 0.8s of 20% speed

        // Trigger kill camera + shockwave
        const deadBoss = (deadEnemies || []).find((e: any) => e.isBoss);
        if (deadBoss) {
          cameraRef.current = {
            zoom: 1.3,
            targetX: deadBoss.x,
            targetY: deadBoss.y,
            currentX: cameraRef.current.currentX || CANVAS_W / 2,
            currentY: cameraRef.current.currentY || CANVAS_H / 2,
            active: true,
            duration: 1.5,
            elapsed: 0,
          };
          emitShockwave(s.particles, deadBoss.x, deadBoss.y, '#f97316', 100);
          emitShockwave(s.particles, deadBoss.x, deadBoss.y, '#ef4444', 60);
        }
      }

      // Screen shake on regular enemy deaths (scaled down for performance)
      if (enemiesKilled > 5) {
        triggerShake(
          shakeStackRef.current,
          SHAKE_PRESETS.enemyDeath.intensity,
          SHAKE_PRESETS.enemyDeath.duration
        );
      }

      // Apply meta-upgrade enemy reward bonus
      const metaBonuses = getMetaUpgradeBonuses();
      const bonusMoney =
        moneyEarned > 0 ? Math.floor(moneyEarned * (metaBonuses.enemyReward / 100)) : 0;

      // Apply skill tree gold multiplier
      const skillGoldMult = skillModifiers.goldMultiplier || 1;
      const skillBonusMoney = moneyEarned > 0 ? Math.floor(moneyEarned * (skillGoldMult - 1)) : 0;

      // Apply event wave gold multiplier
      let eventMultiplier = 1;
      if (currentEventWave?.effect?.goldMultiplier) {
        eventMultiplier = currentEventWave.effect.goldMultiplier;
      }
      if (currentEventWave?.effect?.rewardMultiplier) {
        eventMultiplier *= currentEventWave.effect.rewardMultiplier;
      }

      const eventBonusMoney = moneyEarned > 0 ? Math.floor(moneyEarned * (eventMultiplier - 1)) : 0;

      // Combo gold bonus
      const combo = comboRef.current;
      let comboGoldBonus = 0;
      if (combo.chainKills > 1 && moneyEarned > 0) {
        comboGoldBonus = Math.floor(moneyEarned * (combo.currentMultiplier - 1));
      }

      const totalMoneyEarned =
        moneyEarned + bonusMoney + skillBonusMoney + eventBonusMoney + comboGoldBonus;

      s.money += totalMoneyEarned;
      s.score += totalMoneyEarned;
      s.lives -= healthLost;

      if (moneyEarned > 0) {
        commitSessionStats({
          goldEarned: sessionStatsRef.current.goldEarned + moneyEarned,
          score: s.score,
          timeSeconds: sessionStatsRef.current.timeSeconds,
        });
      }

      if (enemiesKilled > 0) {
        commitSessionStats({
          enemiesKilled: sessionStatsRef.current.enemiesKilled + enemiesKilled,
          bossesKilled: sessionStatsRef.current.bossesKilled + bossesKilled,
          damageDealt: sessionStatsRef.current.damageDealt + projectileResult.damageDealt,
          score: s.score,
          timeSeconds: sessionStatsRef.current.timeSeconds,
        });
        const updatedStats = syncPersistentStats((current) => ({
          ...current,
          totalEnemiesKilled: (current.totalEnemiesKilled || 0) + enemiesKilled,
          bossesKilled: (current.bossesKilled || 0) + bossesKilled,
          totalGoldEarned: (current.totalGoldEarned || 0) + moneyEarned,
          totalDamageDealt: (current.totalDamageDealt || 0) + projectileResult.damageDealt,
          maxGold: Math.max(current.maxGold || 0, s.money),
        }));
        const unlockResult = evaluateAchievements(updatedStats, s.money);
        if (unlockResult.reward > 0) {
          s.money += unlockResult.reward;
        }
        if (unlockResult.unlockedAchievements?.[0]) {
          const unlocked = unlockResult.unlockedAchievements[0];
          setAchievementPopup({
            name: unlocked.name,
            description: unlocked.description,
            icon: unlocked.icon,
            reward: unlocked.reward,
          });
        }
      }

      if (healthLost > 0) {
        waveDamageTakenRef.current += healthLost;
      }

      if (s.lives <= 0) {
        s.lives = 0;
        s.gameOver = true;
        setGameState('gameover');
        setShowPauseMenu(false);
        stopMusic();
        playSfx('enemy_death', { volume: 0.8 });
        clearSavedGame();
        const updatedStats = syncPersistentStats((current) => ({
          ...current,
          gamesPlayed: (current.gamesPlayed || 0) + 1,
          highestScore: Math.max(current.highestScore || 0, s.score),
          highestWave: Math.max(current.highestWave || 0, s.wave),
          gameTimeSeconds:
            (current.gameTimeSeconds || 0) + Math.floor(sessionStatsRef.current.timeSeconds),
          maxGold: Math.max(current.maxGold || 0, s.money),
        }));
        checkAndUnlockAchievements(updatedStats, s.money);

        if (gameMode === 'endless') {
          const { entry } = updateEndlessScore(playerName || 'Player', getCheckpointWave(s.wave, s.waveActive), s.score);
          endlessRecordId.current = entry.id;
        }

        // Daily challenge: Validate on defeat
        if (gameMode === 'challenge') {
          validateAndAwardChallenge('defeat');
        }
      }

      if (!s.gameOver && s.waveActive && s.waveSpawnQueue.length === 0 && s.enemies.length === 0) {
        s.waveActive = false;
        setMidWaveEventBanner(null); // Clear mid-wave event banner between waves
        const perfectWave = waveDamageTakenRef.current === 0;
        const cleanBonus = gameMode === 'campaign' ? getCampaignClearBonus(s.wave, perfectWave) : 0;
        const pressureBonus = gameMode === 'endless' ? getEndlessPressure(s.wave)?.reward || 0 : 0;
        const baseBonus = START_WAVE_BONUS_BASE + s.wave * 12 + cleanBonus + pressureBonus;

        // Apply meta-upgrade wave bonus
        const metaBonuses = getMetaUpgradeBonuses();
        const bonusMultiplier = 1 + metaBonuses.waveBonus / 100;
        const bonus = Math.floor(baseBonus * bonusMultiplier);

        s.money += bonus;
        s.score += bonus;
        const activeWorld = s.selectedWorld || selectedWorld || 'forest';
        const activeLevel = s.selectedLevel ?? selectedLevel ?? null;
        const activeLevelDef =
          gameMode === 'campaign' && activeWorld && activeLevel
            ? getLevelForWorld(activeWorld, activeLevel)
            : null;
        const completedCampaignLevel = !!activeLevelDef && s.wave >= activeLevelDef.waves.length;
        const completedArcade = gameMode === 'arcade' && s.wave >= arcadeWaves.length;
        nextWaveDelayRef.current = getWaveRest(gameMode, settings.autoStartWaves);

        commitSessionStats({
          wave: s.wave,
          score: s.score,
          goldEarned: sessionStatsRef.current.goldEarned + bonus,
          wavesWithoutDamage: perfectWave
            ? (sessionStatsRef.current.wavesWithoutDamage || 0) + 1
            : sessionStatsRef.current.wavesWithoutDamage || 0,
        });
        const updatedStats = syncPersistentStats((current) => ({
          ...current,
          totalWavesCompleted: (current.totalWavesCompleted || 0) + 1,
          longestWave: Math.max(current.longestWave || 0, s.wave),
          highestWave: Math.max(current.highestWave || 0, s.wave),
          highestScore: Math.max(current.highestScore || 0, s.score),
          totalGoldEarned: (current.totalGoldEarned || 0) + bonus,
          wavesWithoutDamage: perfectWave
            ? (current.wavesWithoutDamage || 0) + 1
            : current.wavesWithoutDamage || 0,
          maxGold: Math.max(current.maxGold || 0, s.money),
        }));
        const unlockResult = evaluateAchievements(updatedStats, s.money);
        if (unlockResult.reward > 0) {
          s.money += unlockResult.reward;
        }
        if (unlockResult.unlockedAchievements?.[0]) {
          const unlocked = unlockResult.unlockedAchievements[0];
          setAchievementPopup({
            name: unlocked.name,
            description: unlocked.description,
            icon: unlocked.icon,
            reward: unlocked.reward,
          });
        }
        playSfx('wave_complete', { volume: 0.65 });
        emitWaveConfetti(s.particles, CANVAS_W / 2, 110, '#fbbf24', 18);
        triggerShake(
          shakeStackRef.current,
          SHAKE_PRESETS.waveComplete.intensity,
          SHAKE_PRESETS.waveComplete.duration
        );

        // Quiet music between waves
        setMusicIntensity('quiet');

        // Calculate event wave rewards
        if (currentEventWave) {
          const eventBonus = calculateEventRewards(currentEventWave.id, {
            completionTime: sessionStatsRef.current.timeSeconds,
            bossesKilled: sessionStatsRef.current.bossesKilled,
          });
          if (eventBonus > 0) {
            s.money += eventBonus;
            s.score += eventBonus;
          }
          // Clear event wave after completion
          setCurrentEventWave(null);
          setCurrentEventWaveState(null);
        }

        // Check challenge progress for mid-game feedback
        if (gameMode === 'challenge') {
          checkChallengeProgress();
        }

        saveProgress();

        if (completedCampaignLevel || completedArcade) {
          s.victory = true;
          s.gameOver = true;
          setGameState('gameover');
          setShowPauseMenu(false);
          stopMusic();
          clearSavedGame();
          if (completedCampaignLevel && activeWorld && activeLevel) {
            const totalEnemies =
              activeLevelDef?.waves?.reduce(
                (sum: number, wave: any[]) =>
                  sum +
                  wave.reduce((waveSum: number, group: any) => waveSum + (group.count || 0), 0),
                0
              ) || sessionStatsRef.current.enemiesKilled;
            completeLevel(
              activeWorld,
              activeLevel,
              s.score,
              sessionStatsRef.current.enemiesKilled,
              totalEnemies,
              sessionStatsRef.current.towersBuilt,
              s.wave
            );
          }
          syncPersistentStats((current) => ({
            ...current,
            gamesPlayed: (current.gamesPlayed || 0) + 1,
            gamesWon: (current.gamesWon || 0) + 1,
            highestScore: Math.max(current.highestScore || 0, s.score),
            highestWave: Math.max(current.highestWave || 0, s.wave),
            gameTimeSeconds:
              (current.gameTimeSeconds || 0) + Math.floor(sessionStatsRef.current.timeSeconds),
            maxGold: Math.max(current.maxGold || 0, s.money),
          }));

          // Daily challenge: Validate on victory
          if (gameMode === 'challenge') {
            validateAndAwardChallenge('victory');
          }
        }

        if (!settings.autoStartWaves) {
          // Wave complete feedback removed
        }

        // Daily challenge: Check NO_LIVES_LOST on wave completion
        if (gameMode === 'challenge' && !challengeValidatedRef.current) {
          const dailyChallenge = getDailyChallenge();
          if (dailyChallenge?.id === 'no_lives_lost') {
            const currentWavesWithoutDamage = updatedStats.wavesWithoutDamage || 0;
            const isValid = validateChallenge('no_lives_lost', {
              gameState: s,
              wavesWithoutDamage: currentWavesWithoutDamage,
            });
            if (isValid) {
              validateAndAwardChallenge('victory');
            }
          }
        }
      }

      if (
        !s.waveActive &&
        !s.gameOver &&
        nextWaveDelayRef.current > 0
      ) {
        nextWaveDelayRef.current -= dt;
        if (nextWaveDelayRef.current <= 0) {
          startWave();
        }
      }

      if (s.money > (persistentStats.maxGold || 0)) {
        syncPersistentStats((current) => ({
          ...current,
          maxGold: Math.max(current.maxGold || 0, s.money),
        }));
      }

      updateParticles(s.particles, dt);

      // Update screen shake
      shakeOffsetRef.current = updateShake(shakeStackRef.current, dt);

      // Update combo system
      updateCombo(comboRef.current, dt);

      // Update commander cooldowns
      updateCommander(commanderRef.current, dt);

      // Update mid-wave events
      updateActiveEvents(s, dt, midWaveEventsRef.current);

      // Auto-dismiss mid-wave event banner after duration
      if (midWaveEventBanner) {
        const now = performance.now() / 1000;
        const activeEvent = midWaveEventsRef.current[0];
        if (!activeEvent || (midWaveEventBanner.duration > 0 && now > activeEvent.endTime)) {
          setMidWaveEventBanner(null);
        }
      }

      // Update kill camera
      const cam = cameraRef.current;
      if (cam.active) {
        cam.elapsed += dt;
        const progress = Math.min(cam.elapsed / cam.duration, 1);
        // Ease out: zoom back to 1, center back to middle
        const ease = 1 - Math.pow(1 - progress, 3);
        cam.currentX = cam.targetX + (CANVAS_W / 2 - cam.targetX) * ease;
        cam.currentY = cam.targetY + (CANVAS_H / 2 - cam.targetY) * ease;
        const currentZoom = cam.zoom + (1 - cam.zoom) * ease;

        if (progress >= 1) {
          cam.active = false;
          cam.zoom = 1;
          cam.currentX = CANVAS_W / 2;
          cam.currentY = CANVAS_H / 2;
        } else {
          cam.zoom = currentZoom;
        }
      }

      syncUi();
    },
    [
      gameState,
      settings.autoStartWaves,
      persistentStats,
      commitSessionStats,
      syncPersistentStats,
      startWave,
      syncUi,
      saveProgress,
      selectedLevel,
      selectedWorld,
      gameMode,
      checkChallengeProgress,
      currentEventWave,
      midWaveEventBanner,
      playerName,
      validateAndAwardChallenge,
    ]
  );

  const render = useCallback(() => {
    const ctx = canvasRef.current ? canvasRef.current.getContext('2d') : null;

    if (!ctx) {
      return;
    }

    const s = stateRef.current;
    const shakeOffset = shakeOffsetRef.current;
    const hoveredCell = s._hoverTile
      ? { c: s._hoverTile.c, r: s._hoverTile.r, valid: s._hoverTile.valid }
      : undefined;
    const selectedTowerObj =
      selectedTowerId === null
        ? null
        : (s.towers.find((tower) => tower.id === selectedTowerId) ?? null);

    // Get synergy visuals for rendering
    const activeSynergies = (s as any).activeSynergies || [];
    const synergyVisuals = getSynergyVisuals(activeSynergies);
    const isNight = dayNightRef.current.phase === 'night';
    const terrain = terrainRef.current;
    const supportBuffs = supportBuffRef.current;

    // Pass accessibility settings to renderer
    renderFrame(
      ctx,
      s as any,
      {
        selectedType: selectedTower,
        hoveredCell,
        selectedTower: selectedTowerObj,
        synergyVisuals,
        activeSynergies,
        shakeOffset,
        camera: cameraRef.current,
        isNight,
        terrain,
        weather: weatherRef.current,
        skillTree: skillTreeRef.current,
        supportBuffs,
      } as any,
      {
        colorblindMode: settings.colorblindMode || false,
        highContrast: settings.highContrast || false,
        reducedMotion: settings.reducedMotion || false,
      },
      offscreenLayersRef.current
    );
  }, [
    canvasRef,
    selectedTower,
    selectedTowerId,
    settings.colorblindMode,
    settings.highContrast,
    settings.reducedMotion,
  ]);

  // 🔧 FIX: Improved game loop with better dependency handling
  useEffect(() => {
    // Only start loop when in playing state and canvas is ready
    if (gameState !== 'playing' || !canvasReady) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    let animationFrameId: number;

    const loop = (timestamp: number) => {
      if (lastTimeRef.current === null) {
        lastTimeRef.current = timestamp;
      }

      const dt = Math.min((timestamp - lastTimeRef.current) / 1000, 0.05);
      lastTimeRef.current = timestamp;

      const steps = gameMode === 'challenge' ? 1 : pace;
      for (let step = 0; step < steps; step++) update(dt);
      render();

      animationFrameId = requestAnimationFrame(loop);
      rafRef.current = animationFrameId;
    };

    animationFrameId = requestAnimationFrame(loop);
    rafRef.current = animationFrameId;

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTimeRef.current = null;
    };
  }, [gameState, canvasReady, gameMode, pace, render, update]);

  const togglePause = useCallback(() => {
    const s = stateRef.current;
    s.paused = !s.paused;
    if (!s.paused) {
      lastTimeRef.current = null; // Reset timer on resume
      setShowPauseMenu(false);
      resumeAudio();
    } else {
      setShowPauseMenu(true);
    }
    syncUi();
  }, [syncUi]);

  const restartGame = useCallback(() => {
    nextId = 1;
    endlessRecordId.current = null;

    resetDefaultPathForGame();

    // Apply meta-upgrade bonuses to starting values
    const metaBonuses = getMetaUpgradeBonuses();
    const initialState = createInitialState();

    // Apply difficulty modifiers to starting values
    const difficultyModifiers = {
      easy: { startingGoldBonus: 100, startingLivesBonus: 10 },
      normal: { startingGoldBonus: 0, startingLivesBonus: 0 },
      hard: { startingGoldBonus: -50, startingLivesBonus: -5 },
    };
    const diffMods =
      difficultyModifiers[difficulty as keyof typeof difficultyModifiers] ||
      difficultyModifiers.normal;

    initialState.money = STARTING_MONEY + metaBonuses.startingGold + diffMods.startingGoldBonus;
    initialState.lives = STARTING_HEALTH + metaBonuses.startingLives + diffMods.startingLivesBonus;

    stateRef.current = initialState;
    lastTimeRef.current = null;
    sessionStartRef.current = Date.now();
    sessionStatsRef.current = createSessionStats();
    setSessionStats(sessionStatsRef.current);
    waveDamageTakenRef.current = 0;
    nextWaveDelayRef.current = 0;
    setShowPauseMenu(false);
    setSelectedTower('basic');
    setSelectedTowerId(null);
    setShowBranchingUpgrades(false);
    clearSavedGame();
    shakeStackRef.current = [];
    shakeOffsetRef.current = { offsetX: 0, offsetY: 0 };
    slowMoRef.current = { remaining: 0, factor: 1 };
    comboRef.current = createComboTracker();
    midWaveEventsRef.current = [];
    setMidWaveEventBanner(null);
    weatherRef.current = createWeatherState(stateRef.current.selectedWorld || 'forest');
    dayNightRef.current = { phase: 'day', waveCount: 0 };
    commanderRef.current = createCommanderState();
    terrainRef.current = createTerrainState();
    skillTreeRef.current = createSkillTreeState();
    supportBuffRef.current = createSupportBuffState();
    spatialGridRef.current = createSpatialGrid(GRID_W, GRID_H);
    setCurrentEventWave(null);
    setCurrentEventWaveState(null);
    syncUi();
  }, [difficulty, syncUi]);

  // Commander ability handler will be added when CommanderAbilityBar is implemented

  const handleUpgrade = useCallback(
    (towerId: number) => {
      const s = stateRef.current;
      const tower = s.towers.find((candidate) => candidate.id === towerId);
      if (!tower) return;

      const cost = getUpgradeCost(tower);
      if (cost === null || s.money < cost) {
        return;
      }

      if (upgradeTower(tower)) {
        s.money -= cost;

        // Track challenge gold spent on upgrades
        if (gameMode === 'challenge') {
          challengeGoldSpentRef.current += cost;
        }

        playSfx('upgrade', { volume: 0.65 });
        emitUpgradeBurst(
          s.particles,
          tower.x,
          tower.y,
          TOWER_DEFS[tower.type as keyof typeof TOWER_DEFS]?.color || '#fbbf24'
        );
        saveProgress();
        syncUi();
      }
    },
    [gameMode, saveProgress, syncUi]
  );

  const handleSell = useCallback(
    (towerId: number) => {
      const s = stateRef.current;
      const towerIndex = s.towers.findIndex((candidate) => candidate.id === towerId);
      if (towerIndex === -1) return;

      const tower = s.towers[towerIndex];
      let refund = getSellValue(tower, SELL_REFUND_PCT);
      // Skill tree: golden_touch increases sell value by 50%
      const sellMult =
        (getSkillModifiers(skillTreeRef.current) as Record<string, number>).sellValueMultiplier ||
        1;
      refund = Math.floor(refund * sellMult);
      s.money += refund;
      s.placedTiles.delete(`${tower.col},${tower.row}`);
      s.towers.splice(towerIndex, 1);
      setSelectedTowerId(null);
      commitSessionStats({
        towersSold: sessionStatsRef.current.towersSold + 1,
        timeSeconds: sessionStatsRef.current.timeSeconds,
      });
      syncPersistentStats((current) => ({
        ...current,
        totalTowersSold: (current.totalTowersSold || 0) + 1,
        totalGoldEarned: (current.totalGoldEarned || 0) + refund,
        maxGold: Math.max(current.maxGold || 0, s.money),
      }));
      playSfx('sell', { volume: 0.65 });
      saveProgress();
      syncUi();
    },
    [commitSessionStats, saveProgress, syncPersistentStats, syncUi]
  );

  const handleBranchUpgrade = useCallback(
    (towerId: number, branchKey: string, tierIndex: number) => {
      const s = stateRef.current;
      const tower = s.towers.find((candidate) => candidate.id === towerId);
      if (!tower) return;

      const towerDef =
        TOWER_DEFS[tower.type as keyof typeof TOWER_DEFS] ||
        TOWER_DEFS[tower.defId as keyof typeof TOWER_DEFS];
      if (!towerDef || !canBuyTowerBranches(tower)) return;

      const branch = (towerDef as any).branches[branchKey];
      if (!branch || !branch.tiers || !branch.tiers[tierIndex]) return;

      const tier = branch.tiers[tierIndex];
      if (s.money < tier.cost) {
        return;
      }

      // Initialize branches object if it doesn't exist
      if (!tower.branches) {
        tower.branches = {};
      }

      // Initialize this branch if it doesn't exist
      if (!tower.branches[branchKey]) {
        tower.branches[branchKey] = 0;
      }

      // Check if this tier is already purchased
      if (tower.branches[branchKey] > tierIndex) {
        return;
      }

      // Check if previous tier is purchased (prerequisite)
      if (tierIndex > 0 && tower.branches[branchKey] < tierIndex) {
        return;
      }

      // Purchase the tier
      s.money -= tier.cost;
      tower.branches[branchKey] = tierIndex + 1;

      if (gameMode === 'challenge') {
        challengeGoldSpentRef.current += tier.cost;
      }

      playSfx('upgrade', { volume: 0.65 });
      emitUpgradeBurst(s.particles, tower.x, tower.y, towerDef.color || '#fbbf24');
      saveProgress();
      syncUi();
    },
    [gameMode, saveProgress, syncUi]
  );

  const getCanvasPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (!canvasRef.current) return null;
      const rect = canvasRef.current.getBoundingClientRect();
      const scaleX = CANVAS_W / rect.width;
      const scaleY = CANVAS_H / rect.height;
      return {
        px: (clientX - rect.left) * scaleX,
        py: (clientY - rect.top) * scaleY,
      };
    },
    [canvasRef]
  );

  const allowedTowers = useMemo(() => {
    if (gameMode === 'arcade') return ['basic', 'splash', 'ice', 'sniper', 'poison', 'archer'];
    const mission = gameMode === 'campaign' && selectedWorld && selectedLevel
      ? getLevelForWorld(selectedWorld, selectedLevel) : null;
    return mission?.availableTowers || [...new Set(getUnlockedCategories(progression)
      .filter((category) => category.unlocked)
      .flatMap((category) => category.towers))];
  }, [gameMode, progression, selectedLevel, selectedWorld]);

  useEffect(() => {
    if (!allowedTowers.includes(selectedTower)) setSelectedTower(allowedTowers[0] || 'basic');
  }, [allowedTowers, selectedTower]);

  const interactWithTile = useCallback(
    (col: number, row: number) => {
      const s = stateRef.current;
      if (s.paused || s.gameOver) return;
      const key = `${col},${row}`;

      // Check if clicking on existing tower
      const clickedTower = s.towers.find((tower) => tower.col === col && tower.row === row);
      if (clickedTower) {
        setShowBranchingUpgrades(false);
        setSelectedTowerId(clickedTower.id);
        return;
      }

      // Validate placement
      if (col < 0 || row < 0 || col >= COLS || row >= ROWS) return;
      if (PATH_TILES.has(key) || s.placedTiles.has(key)) {
        return;
      }

      const def = TOWER_DEFS[selectedTowerRef.current as keyof typeof TOWER_DEFS];
      if (!def || !allowedTowers.includes(selectedTowerRef.current)) {
        return;
      }

      // Apply meta-upgrade tower discount
      const metaBonuses = getMetaUpgradeBonuses();
      const discountMultiplier = 1 - metaBonuses.towerDiscount / 100;
      const discountedCost = Math.floor(def.cost * discountMultiplier);

      if (s.money < discountedCost) {
        return;
      }

      const tower = createTower(selectedTowerRef.current, col, row);
      tower.id = uid();
      s.towers.push(tower);
      s.placedTiles.add(key);
      s.money -= discountedCost;

      // Track challenge data
      if (gameMode === 'challenge') {
        challengeGoldSpentRef.current += def.cost;
        challengeTowerTypesRef.current.add(selectedTowerRef.current);
      }

      commitSessionStats({
        towersBuilt: sessionStatsRef.current.towersBuilt + 1,
        timeSeconds: sessionStatsRef.current.timeSeconds,
      });
      syncPersistentStats((current) => ({
        ...current,
        totalTowersBuilt: (current.totalTowersBuilt || 0) + 1,
        maxGold: Math.max(current.maxGold || 0, s.money),
      }));
      playSfx('tower_place', { volume: 0.7 });
      emitPlacementBurst(s.particles, tower.x, tower.y, def.color);
      triggerShake(
        shakeStackRef.current,
        SHAKE_PRESETS.towerPlace.intensity,
        SHAKE_PRESETS.towerPlace.duration
      );
      saveProgress();
      syncUi();
    },
    [allowedTowers, commitSessionStats, gameMode, saveProgress, syncPersistentStats, syncUi]
  );

  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(event.clientX, event.clientY);
    if (point) interactWithTile(Math.floor(point.px / TILE_SIZE), Math.floor(point.py / TILE_SIZE));
  };

  const setTileHover = useCallback(
    (c: number, r: number) => {
      const key = `${c},${r}`;

      const towerDef = TOWER_DEFS[selectedTowerRef.current as keyof typeof TOWER_DEFS];

      // Apply meta-upgrade tower discount for hover validation
      const metaBonuses = getMetaUpgradeBonuses();
      const discountMultiplier = 1 - metaBonuses.towerDiscount / 100;
      const discountedCost = towerDef ? Math.floor(towerDef.cost * discountMultiplier) : 0;

      const valid =
        c >= 0 &&
        r >= 0 &&
        c < COLS &&
        r < ROWS &&
        !PATH_TILES.has(key) &&
        !stateRef.current.placedTiles.has(key) &&
        stateRef.current.money >= discountedCost;

      stateRef.current._hoverTile = { c, r, valid };
    },
    []
  );

  const handleCanvasMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(event.clientX, event.clientY);
    if (point) setTileHover(Math.floor(point.px / TILE_SIZE), Math.floor(point.py / TILE_SIZE));
  };

  const handleMouseLeave = useCallback(() => {
    stateRef.current._hoverTile = undefined;
  }, []);

  const handleCanvasKey = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const delta = move[event.key];
    const tile = keyboardTile.current;
    if (delta) {
      event.preventDefault();
      tile.col = Math.max(0, Math.min(COLS - 1, tile.col + delta[0]));
      tile.row = Math.max(0, Math.min(ROWS - 1, tile.row + delta[1]));
      setTileHover(tile.col, tile.row);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      interactWithTile(tile.col, tile.row);
      setTileHover(tile.col, tile.row);
    }
  };

  const towerButtons = allowedTowers.map((id: keyof typeof TOWER_DEFS) => {
    const def = TOWER_DEFS[id];
    const cost = Math.floor(def.cost * (1 - getMetaUpgradeBonuses().towerDiscount / 100));
    return (
      <button key={id} type="button" aria-pressed={selectedTower === id}
        onClick={() => setSelectedTower(id)}
        onMouseEnter={() => setHoveredTowerId(id)} onMouseLeave={() => setHoveredTowerId(null)}>
        <span><strong>{def.label}</strong><small>{def.description}</small></span>
        <span className="td-gold">{cost}g</span>
      </button>
    );
  });

  const selectedTowerModel =
    selectedTowerId === null
      ? null
      : (stateRef.current.towers.find((tower) => tower.id === selectedTowerId) ?? null);
  const hoveredTowerDef = hoveredTowerId
    ? TOWER_DEFS[hoveredTowerId as keyof typeof TOWER_DEFS]
    : null;
  const hoveredTowerStats = hoveredTowerDef?.levels?.[0] ?? null;
  const hoveredTowerNextStats = hoveredTowerDef?.levels?.[1] ?? null;
  const nextWavePreview = useMemo(
    () =>
      summarizeWave(
        buildWaveQueue(ui.wave + 1, selectedWorld || 'forest', gameMode, selectedLevel, difficulty)
      ),
    [ui.wave, selectedWorld, selectedLevel, gameMode, difficulty]
  );
  const currentSessionStats = { ...sessionStats, timeSeconds: sessionStatsRef.current.timeSeconds };

  // Game flow handlers
  const configureRun = useCallback((mode: GameMode, world: keyof typeof WORLDS, level: number | null) => {
    const state = stateRef.current;
    state.gameMode = mode;
    state.selectedWorld = world;
    state.selectedLevel = level;
    if (mode === 'arcade') {
      state.money += 110;
      state.lives = Math.max(1, state.lives - 8);
    }
    setGameMode(mode);
    setSelectedWorld(world);
    setSelectedLevel(level);
    setPace(mode === 'arcade' ? 2 : 1);
    applyPathForMode(mode, world, level);
    offscreenLayersRef.current = createOffscreenLayers(world);
    weatherRef.current = createWeatherState(world);
    syncUi();
    saveProgress();
  }, [saveProgress, syncUi]);

  const beginRun = useCallback((mode: GameMode, world: keyof typeof WORLDS, level: number | null) => {
    initAudio();
    resumeAudio();
    startMusic('action');
    restartGame();
    configureRun(mode, world, level);
    setGameState('playing');
    setShowTutorial(mode === 'campaign' && !settings.tutorialCompleted);
  }, [configureRun, restartGame, settings.tutorialCompleted]);

  const handleStartNewGame = () => beginRun('campaign', 'forest', 1);
  const handleStartArcade = () => beginRun('arcade', 'forest', null);
  const handleStartEndless = () => beginRun('endless', 'forest', null);
  const handleStartChallenge = () => beginRun('challenge', 'forest', null);

  const handleContinue = useCallback(() => {
    const savedGame = loadGameState();
    if (!savedGame) {
      beginRun('campaign', 'forest', 1);
      return;
    }
    initAudio();
    resumeAudio();
    startMusic('action');
    hydrateSavedGame(savedGame);
    setPace(savedGame.gameMode === 'arcade' ? 2 : 1);
    setGameState('playing');
    setShowTutorial(false);
  }, [beginRun, hydrateSavedGame]);

  // World and Level Selection Handlers
  const handleEnterWorldSelect = useCallback(() => {
    const worlds = getWorldsWithStatus();
    setWorldsData(worlds);
    setGameState('worldSelect');
  }, []);

  const handleSelectWorld = useCallback((worldId: keyof typeof WORLDS) => {
    if (isWorldUnlocked(worldId)) {
      setSelectedWorld(worldId);
      const levels = getLevelsWithStatus(worldId);
      setLevelsData(levels);
      setGameState('levelSelect');
    }
  }, []);

  const handleSelectLevel = useCallback(
    (level: number) => {
      if (selectedWorld && isLevelUnlocked(selectedWorld, level)) {
        beginRun('campaign', selectedWorld, level);
      }
    },
    [beginRun, selectedWorld]
  );

  const handleBackToWorlds = useCallback(() => {
    setSelectedWorld(null);
    setGameState('worldSelect');
  }, []);

  const handleTutorialComplete = useCallback(() => {
    setShowTutorial(false);
    setSettings((current: typeof settings) => ({ ...current, tutorialCompleted: true }));
  }, []);

  const tutorialOverlay = showTutorial ? (
    <TutorialOverlay isOpen={showTutorial} onComplete={handleTutorialComplete} />
  ) : null;

  const handlePlayAgain = useCallback(() => {
    const current = stateRef.current;
    beginRun(current.gameMode || 'campaign', current.selectedWorld || 'forest', current.selectedLevel ?? null);
  }, [beginRun]);

  const handleBackToMenu = useCallback(() => {
    if (gameState === 'playing' && !stateRef.current.gameOver) {
      saveProgress();
    }
    setShowPauseMenu(false);
    stopMusic();
    setGameState('menu');
    syncUi();
  }, [gameState, saveProgress, syncUi]);

  // 🔧 FIX: Render fallback if canvas isn't ready
  if (!canvasReady && gameState === 'playing') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#08111f',
          color: '#fff',
        }}
      >
        <div style={{ textAlign: 'center', padding: 24 }}>
          <h2>🎮 Loading Game...</h2>
          <p style={{ color: 'rgba(255,255,255,0.7)' }}>Initializing canvas...</p>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 16,
              padding: '10px 24px',
              background: '#3b82f6',
              border: 'none',
              borderRadius: 8,
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            Reload Page
          </button>
        </div>
      </div>
    );
  }

  // Render Main Menu
  if (gameState === 'menu') {
    const savedGame = loadGameState();
    return (
      <>
        <MainMenu
          hasSaveGame={!!savedGame}
          onStartNewGame={handleStartNewGame}
          onStartArcade={handleStartArcade}
          onStartEndless={handleStartEndless}
          onContinue={handleContinue}
          onOpenSettings={() => setShowSettings(true)}
          onEnterWorldSelect={handleEnterWorldSelect}
          onStartChallenge={handleStartChallenge}
          stats={persistentStats}
          difficulty={difficulty}
          onDifficultyChange={handleDifficultyChange}
        />
        <SettingsModal
          {...({
            isOpen: showSettings,
            onClose: () => setShowSettings(false),
            onApplySettings: (next: any) => setSettings({ ...next }),
          } as any)}
        />
      </>
    );
  }

  // Render World Select Screen
  if (gameState === 'worldSelect') {
    return (
      <div
        style={{
          minHeight: '100vh',
          background:
            'radial-gradient(circle at top, rgba(59,130,246,0.18), transparent 32%), linear-gradient(180deg, #08111f 0%, #0b1020 45%, #06070c 100%)',
          color: '#e5e7eb',
          fontFamily: 'Courier New, monospace',
          padding: 16,
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <h1
            style={{
              margin: 0,
              fontSize: 'clamp(22px, 4vw, 36px)',
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              background: 'linear-gradient(90deg, #60a5fa, #fbbf24, #f87171)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            Select World
          </h1>
          <p style={{ margin: '8px 0 0', color: 'rgba(255,255,255,0.35)', fontSize: 14 }}>
            Choose your next adventure
          </p>
        </div>

        {/* World Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 16,
            maxWidth: 1200,
            margin: '0 auto',
          }}
        >
          {worldsData.map((world: any) => (
            <div
              key={world.id}
              onClick={() => world.unlocked && handleSelectWorld(world.id)}
              style={{
                padding: 20,
                borderRadius: 16,
                background: world.unlocked
                  ? `linear-gradient(135deg, ${world.colors.terrain}22, ${world.colors.background}44)`
                  : 'rgba(255,255,255,0.03)',
                border: `2px solid ${world.unlocked ? world.themeColor + '66' : 'rgba(255,255,255,0.1)'}`,
                cursor: world.unlocked ? 'pointer' : 'not-allowed',
                opacity: world.unlocked ? 1 : 0.5,
                transition: 'all 0.2s ease',
                transform: world.unlocked ? 'scale(1.02)' : 'scale(1)',
              }}
            >
              {/* World Header */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 12,
                }}
              >
                <h2 style={{ margin: 0, fontSize: 18, color: world.themeColor }}>{world.name}</h2>
                {world.completed && <span style={{ fontSize: 20 }}>🏆</span>}
                {!world.unlocked && <span style={{ fontSize: 16, opacity: 0.6 }}>🔒</span>}
              </div>

              {/* Progress */}
              <div style={{ marginBottom: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    marginBottom: 4,
                  }}
                >
                  <span style={{ color: 'rgba(255,255,255,0.6)' }}>Progress</span>
                  <span style={{ color: '#fbbf24' }}>
                    {world.stars} / {world.maxStars} ⭐
                  </span>
                </div>
                <div
                  style={{
                    height: 6,
                    background: 'rgba(255,255,255,0.1)',
                    borderRadius: 3,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${(world.stars / world.maxStars) * 100}%`,
                      height: '100%',
                      background: world.themeColor,
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>
                  {world.levelsCompleted} / {world.levelCount} levels completed
                </div>
              </div>

              {/* Description */}
              <p
                style={{ margin: 0, fontSize: 13, color: 'rgba(255,255,255,0.6)', lineHeight: 1.5 }}
              >
                {world.description}
              </p>

              {/* Unlock hint */}
              {!world.unlocked && world.unlockRequirement && (
                <div style={{ marginTop: 12, fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>
                  🔓 Complete {world.unlockRequirement.level} in{' '}
                  {WORLDS[world.unlockRequirement.world as keyof typeof WORLDS]?.name}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Back Button */}
        <div style={{ textAlign: 'center', marginTop: 24 }}>
          <button
            onClick={handleBackToMenu}
            style={{
              padding: '12px 32px',
              fontSize: 14,
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 8,
              color: '#e5e7eb',
              cursor: 'pointer',
            }}
          >
            ← Back to Menu
          </button>
        </div>

        <SettingsModal
          {...({
            isOpen: showSettings,
            onClose: () => setShowSettings(false),
            onApplySettings: (next: any) => setSettings({ ...next }),
          } as any)}
        />
      </div>
    );
  }

  // Render Level Select Screen
  if (gameState === 'levelSelect' && selectedWorld) {
    const world = WORLDS[selectedWorld];
    return (
      <div
        style={{
          minHeight: '100vh',
          background: `radial-gradient(circle at top, ${world?.colors?.accent || '#60a5fa'}22, transparent 32%), linear-gradient(180deg, #08111f 0%, #0b1020 45%, #06070c 100%)`,
          color: '#e5e7eb',
          fontFamily: 'Courier New, monospace',
          padding: 16,
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <h1
            style={{
              margin: 0,
              fontSize: 'clamp(22px, 4vw, 36px)',
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: world?.themeColor || '#60a5fa',
            }}
          >
            {world?.name || 'Select Level'}
          </h1>
          <p style={{ margin: '8px 0 0', color: 'rgba(255,255,255,0.35)', fontSize: 14 }}>
            Choose your challenge
          </p>
        </div>

        {/* Level Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 12,
            maxWidth: 900,
            margin: '0 auto',
          }}
        >
          {levelsData.map((level: any) => (
            <button
              type="button"
              key={level.level}
              disabled={!level.unlocked}
              onClick={() => handleSelectLevel(level.level)}
              style={{
                padding: 16,
                borderRadius: 12,
                background: level.unlocked
                  ? `linear-gradient(135deg, ${world?.colors?.terrain || '#2d5a1b'}33, ${world?.colors?.background || '#1a2f1a'}44)`
                  : 'rgba(255,255,255,0.03)',
                border: `2px solid ${level.unlocked ? (world?.themeColor || '#2d5a1b') + '66' : 'rgba(255,255,255,0.1)'}`,
                cursor: level.unlocked ? 'pointer' : 'not-allowed',
                opacity: level.unlocked ? 1 : 0.5,
                textAlign: 'center',
                transition: 'all 0.2s ease',
              }}
            >
              {/* Level Number */}
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 700,
                  marginBottom: 8,
                  color: level.unlocked ? world?.themeColor : 'rgba(255,255,255,0.3)',
                }}
              >
                {level.level}
              </div>
              <div className="td-map-name">{selectedWorld && getLevelForWorld(selectedWorld, level.level)?.name}</div>

              {/* Stars */}
              <div style={{ fontSize: 14, marginBottom: 4 }}>
                {level.completed ? '⭐'.repeat(level.stars) : '☆'.repeat(3)}
              </div>

              {/* Status */}
              <div
                style={{
                  fontSize: 10,
                  color: level.completed ? '#4ade80' : 'rgba(255,255,255,0.4)',
                }}
              >
                {level.completed ? '✓ Complete' : level.unlocked ? 'Ready' : 'Locked'}
              </div>
            </button>
          ))}
        </div>

        {/* Back Button */}
        <div style={{ textAlign: 'center', marginTop: 24 }}>
          <button
            onClick={handleBackToWorlds}
            style={{
              padding: '12px 32px',
              fontSize: 14,
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 8,
              color: '#e5e7eb',
              cursor: 'pointer',
            }}
          >
            ← Back to Worlds
          </button>
        </div>

        <SettingsModal
          {...({
            isOpen: showSettings,
            onClose: () => setShowSettings(false),
            onApplySettings: (next: any) => setSettings({ ...next }),
          } as any)}
        />
      </div>
    );
  }

  // Render Game Over / Victory Screen
  if (gameState === 'gameover' || ui.gameOver) {
    return (
      <div
        style={{
          minHeight: '100vh',
          background:
            'radial-gradient(circle at top, rgba(59,130,246,0.18), transparent 32%), linear-gradient(180deg, #08111f 0%, #0b1020 45%, #06070c 100%)',
          color: '#e5e7eb',
          fontFamily: 'Courier New, monospace',
          padding: 16,
          boxSizing: 'border-box',
        }}
      >
        <ResultsScreen
          isOpen={true}
          isVictory={ui.victory}
          stats={currentSessionStats}
          onPlayAgain={handlePlayAgain}
          onMainMenu={handleBackToMenu}
          playerName={playerName}
          onPlayerNameChange={(name: string) => {
            setPlayerName(name);
            if (endlessRecordId.current) updateEndlessRecordName(endlessRecordId.current, name);
            try {
              localStorage.setItem('towerDefense_playerName', name);
            } catch {}
          }}
        />
        <div style={{ textAlign: 'center', padding: 20 }}>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>
            Wave {ui.wave} • Score {ui.score}
          </div>
        </div>
        <SettingsModal
          {...({
            isOpen: showSettings,
            onClose: () => setShowSettings(false),
            onApplySettings: (next: any) => setSettings({ ...next }),
          } as any)}
        />
      </div>
    );
  }

  // Gameplay workspace
  const textScale = getTextSizeMultiplier(settings.textSize || 'medium');
  const levelDef = selectedWorld && selectedLevel ? getLevelForWorld(selectedWorld, selectedLevel) : null;
  const modeTitle = {
    campaign: levelDef?.name || 'Campaign',
    arcade: 'Blitz',
    endless: 'Endless',
    challenge: 'Daily Challenge',
  }[gameMode];
  const waveLimit = gameMode === 'arcade' ? arcadeWaves.length : gameMode === 'campaign' ? levelDef?.waves?.length : null;
  const nextWave = ui.wave + 1;
  const pressure = gameMode === 'endless' ? getEndlessPressure(nextWave) : null;

  return (
    <div className="td-field" style={{ fontSize: `${textScale * 100}%` }}>
      <header className="td-field-heading">
        <div><span className="td-game-name">Tower Defense</span><h1>{modeTitle}</h1></div>
        <button type="button" onClick={() => setShowSettings(true)}>Settings</button>
      </header>
      <div className="td-command-bar">
        <div className="td-wave-controls">
          <button type="button" className="td-primary" onClick={startWave} disabled={ui.paused || ui.waveActive}>
            {ui.waveActive ? `Wave ${ui.wave} active` : `Send wave ${nextWave}`}
          </button>
          <button type="button" onClick={togglePause}>{ui.paused ? 'Resume' : 'Pause'}</button>
          {gameMode !== 'challenge' && <label>Speed
            <select aria-label="Simulation speed" value={pace} onChange={(event) => setPace(Number(event.target.value))}>
              <option value={1}>1×</option><option value={2}>2×</option>
            </select>
          </label>}
          {ui.rest > 0 && <span className="td-countdown">Auto in {ui.rest}s</span>}
        </div>
        <dl className="td-field-stats">
          <div><dt>Gold</dt><dd>{ui.money}</dd></div>
          <div><dt>Lives</dt><dd>{ui.lives}</dd></div>
          <div><dt>Wave</dt><dd>{ui.wave}{waveLimit ? ` / ${waveLimit}` : ''}</dd></div>
          <div><dt>Score</dt><dd>{ui.score}</dd></div>
        </dl>
      </div>

      {/* Daily Challenge Progress Display */}
      {gameMode === 'challenge' &&
        !ui.gameOver &&
        (() => {
          const dailyChallenge = getDailyChallenge();
          if (!dailyChallenge) return null;

          const goldSpent = challengeGoldSpentRef.current;
          const towerTypes = Array.from(challengeTowerTypesRef.current);
          const wavesWithoutDamage = sessionStatsRef.current.wavesWithoutDamage || 0;

          let progressText = '';
          let progressDetail = '';

          switch (dailyChallenge.id) {
            case 'speed_run':
              progressText = 'Kill all enemies quickly';
              progressDetail = 'Time will be checked on completion';
              break;
            case 'tight_budget':
              progressText = `Gold spent: ${goldSpent} / 200`;
              progressDetail = goldSpent <= 200 ? 'On track!' : 'Over budget';
              break;
            case 'no_lives_lost':
              progressText = `Waves without damage: ${wavesWithoutDamage} / 3`;
              progressDetail = wavesWithoutDamage >= 3 ? 'Challenge complete!' : 'Keep defending!';
              break;
            case 'single_tower':
              progressText = `Tower types used: ${towerTypes.length}`;
              progressDetail = towerTypes.length <= 1 ? 'On track!' : 'Too many types';
              break;
            case 'elemental_only':
              progressText = `Elements used: ${Array.from(new Set(towerTypes.map((t) => (TOWER_DEFS[t as keyof typeof TOWER_DEFS] as any)?.world || 'unknown').filter(Boolean))).join(', ') || 'None yet'}`;
              progressDetail = 'Use only one element';
              break;
            default:
              progressText = dailyChallenge.description;
              progressDetail = '';
          }

          return (
            <div
              style={{
                textAlign: 'center',
                marginBottom: 12,
                padding: '10px 16px',
                borderRadius: 10,
                background: `linear-gradient(135deg, ${getDifficultyColor(dailyChallenge.difficulty)}15, ${getDifficultyColor(dailyChallenge.difficulty)}08)`,
                border: `1px solid ${getDifficultyColor(dailyChallenge.difficulty)}40`,
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: getDifficultyColor(dailyChallenge.difficulty),
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  marginBottom: 4,
                }}
              >
                {dailyChallenge.name} - {dailyChallenge.difficulty}
              </div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>{progressText}</div>
              {progressDetail && (
                <div
                  style={{
                    fontSize: 10,
                    color: 'rgba(255,255,255,0.5)',
                    marginTop: 2,
                  }}
                >
                  {progressDetail}
                </div>
              )}
            </div>
          );
        })()}

      {/* Main Game Area */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1fr) 280px',
          gap: 14,
          alignItems: 'start',
          maxWidth: isMobile ? '100%' : 1320,
          margin: '0 auto',
        }}
      >
        {/* Canvas Container */}
        <div style={{ position: 'relative' }}>
          {/* Event Wave Banner */}
          {currentEventWave && <EventWaveBanner eventWave={currentEventWave} />}

          {/* Mid-Wave Event Banner */}
          {midWaveEventBanner && (
            <div
              style={{
                position: 'absolute',
                top: 60,
                left: '50%',
                transform: 'translateX(-50%)',
                padding: '8px 20px',
                background: 'rgba(0,0,0,0.75)',
                border: '2px solid #fbbf24',
                borderRadius: 12,
                color: '#fbbf24',
                fontWeight: 700,
                fontSize: 16,
                letterSpacing: '0.05em',
                whiteSpace: 'nowrap',
                zIndex: 10,
                pointerEvents: 'none',
              }}
            >
              {midWaveEventBanner.icon} {midWaveEventBanner.name}
            </div>
          )}

          <label className="td-mobile-armory">Build
            <select value={selectedTower} onChange={(event) => setSelectedTower(event.target.value)}>
              {allowedTowers.map((id: keyof typeof TOWER_DEFS) => (
                <option key={id} value={id}>{TOWER_DEFS[id].label} · {TOWER_DEFS[id].cost}g</option>
              ))}
            </select>
          </label>

          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="td-battlefield"
            tabIndex={0}
            role="application"
            aria-label="Battlefield"
            aria-describedby="td-board-help"
            onClick={handleCanvasClick}
            onMouseMove={handleCanvasMouseMove}
            onMouseLeave={handleMouseLeave}
            onKeyDown={handleCanvasKey}
            onFocus={() => setTileHover(keyboardTile.current.col, keyboardTile.current.row)}
            onBlur={handleMouseLeave}
          />
          <p id="td-board-help" className="td-board-help">Pick a tower, then select open ground. Arrow keys move. Enter builds or inspects.</p>

          {/* Kill Feed & Combo Overlay */}
          {ui.waveActive && (
            <KillFeed
              key={killFeedTick}
              combo={getComboDisplay(comboRef.current)}
              killFeed={comboRef.current.killFeed}
            />
          )}

          {/* Pause Overlay */}
          {showPauseMenu && ui.paused && !ui.gameOver && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'grid',
                placeItems: 'center',
                borderRadius: 14,
                background: 'rgba(0,0,0,0.55)',
                backdropFilter: 'blur(4px)',
                zIndex: 20,
              }}
            >
              <div
                style={{
                  width: 280,
                  maxWidth: '88%',
                  padding: 20,
                  borderRadius: 16,
                  background: 'rgba(10,15,28,0.92)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    fontSize: 34,
                    letterSpacing: '0.2em',
                    fontWeight: 700,
                    marginBottom: 12,
                  }}
                >
                  PAUSED
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    onClick={togglePause}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 10,
                      border: 'none',
                      background: 'linear-gradient(135deg, #16a34a, #22c55e)',
                      color: '#fff',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Resume
                  </button>
                  <button
                    onClick={handlePlayAgain}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 10,
                      border: '1px solid rgba(248,113,113,0.35)',
                      background: 'rgba(248,113,113,0.12)',
                      color: '#fecaca',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Restart
                  </button>
                  <button
                    onClick={handleBackToMenu}
                    style={{
                      padding: '12px 16px',
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(255,255,255,0.06)',
                      color: '#e2e8f0',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Main Menu
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Tower Upgrade Panel */}
          {selectedTowerModel && !showBranchingUpgrades && (
            <TowerUpgradePanel
              tower={selectedTowerModel}
              money={ui.money}
              onUpgrade={handleUpgrade}
              onSell={handleSell}
              onClose={() => {
                setSelectedTowerId(null);
                setShowBranchingUpgrades(false);
              }}
              onShowBranches={() => setShowBranchingUpgrades(true)}
            />
          )}

          {/* Branching Upgrade Panel */}
          {selectedTowerModel && showBranchingUpgrades && (
            <BranchingUpgradePanel
              tower={selectedTowerModel}
              money={ui.money}
              onPurchaseBranch={(branchKey: string, tierIndex: number) => {
                if (selectedTowerId !== null) {
                  handleBranchUpgrade(selectedTowerId, branchKey, tierIndex);
                }
              }}
              onClose={() => setShowBranchingUpgrades(false)}
            />
          )}
        </div>

        {/* Sidebar Controls - Enhanced Card Design */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <WavePreview
            waveNumber={nextWave}
            entries={nextWavePreview}
            bonusGold={Math.floor((START_WAVE_BONUS_BASE + nextWave * 12 + (pressure?.reward || 0)) * (1 + getMetaUpgradeBonuses().waveBonus / 100))}
            cleanBonus={gameMode === 'campaign' ? Math.floor(getCampaignClearBonus(nextWave, true) * (1 + getMetaUpgradeBonuses().waveBonus / 100)) : 0}
            pressure={pressure}
            advice={getThreatAdvice(nextWavePreview)}
            visible={!ui.gameOver && (!waveLimit || nextWave <= waveLimit)}
          />

          <section className="td-armory" aria-label="Tower roster">
            <h2>Tower roster</h2>
            <div className="td-tower-list">{towerButtons}</div>
          </section>

          <TowerTooltip
            visible={!!hoveredTowerDef}
            tower={hoveredTowerDef}
            stats={hoveredTowerStats}
            nextStats={hoveredTowerNextStats as any}
            allTowers={stateRef.current.towers as unknown as any}
          />

        </div>
      </div>

      {/* Active Bonuses HUD */}
      <ActiveBonusesHUD
        difficulty={difficulty}
        metaBonuses={getMetaUpgradeBonuses()}
        activeSynergies={(stateRef.current as any).activeSynergies || []}
        eventWave={currentEventWave}
      />

      {/* Modals - Rendered at root level to avoid z-index issues */}
      <SettingsModal
        {...({
          isOpen: showSettings,
          onClose: () => setShowSettings(false),
          onApplySettings: (next: any) => setSettings({ ...next }),
        } as any)}
      />
      <ResultsScreen
        isOpen={ui.gameOver || ui.victory}
        isVictory={ui.victory}
        stats={currentSessionStats}
        onPlayAgain={handlePlayAgain}
        onMainMenu={handleBackToMenu}
        playerName={playerName}
        onPlayerNameChange={(name: string) => {
          setPlayerName(name);
          try {
            localStorage.setItem('towerDefense_playerName', name);
          } catch {}
        }}
      />
      <AchievementPopup
        achievement={achievementPopup}
        reward={achievementPopup?.reward || 0}
        onClose={() => setAchievementPopup(null)}
      />
      {challengePopup && (
        <div
          style={{
            position: 'fixed',
            right: 20,
            top: 80,
            zIndex: 300,
            width: 320,
            padding: 16,
            borderRadius: 16,
            background: 'linear-gradient(135deg, rgba(15,23,42,0.98), rgba(30,41,59,0.94))',
            border: '1px solid rgba(74,222,128,0.45)',
            boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div
              style={{
                fontSize: 10,
                letterSpacing: '0.16em',
                color: '#4ade80',
                textTransform: 'uppercase',
              }}
            >
              Challenge Complete
            </div>
            <button
              onClick={() => setChallengePopup(null)}
              style={{
                width: 28,
                height: 28,
                border: 'none',
                borderRadius: 8,
                background: 'rgba(255,255,255,0.08)',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              x
            </button>
          </div>
          <div
            style={{
              marginTop: 10,
              display: 'flex',
              gap: 12,
              alignItems: 'center',
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                display: 'grid',
                placeItems: 'center',
                background: 'rgba(74,222,128,0.12)',
                border: '1px solid rgba(74,222,128,0.25)',
                fontSize: 20,
              }}
            >
              🎯
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>
                {challengePopup.name}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: 'rgba(255,255,255,0.65)',
                  marginTop: 4,
                }}
              >
                {challengePopup.description}
              </div>
            </div>
          </div>
          <div
            style={{
              marginTop: 12,
              fontSize: 12,
              color: '#4ade80',
              fontWeight: 700,
            }}
          >
            +{challengePopup.reward} gold
          </div>
        </div>
      )}
      {tutorialOverlay}
    </div>
  );
}

// 🔧 Helper function - enhanced with synergy + skill tree + support buff system
function updateTowersLikeLoop(
  state: GameState,
  dt: number,
  weatherEffects: Record<string, number> = {},
  commanderEffects: Record<string, number> = {},
  spatialGrid: any = null,
  skillModifiers: Record<string, number> = {},
  skillTree: any = null,
  supportBuffState: any = null
) {
  // Detect active synergies once per frame for all towers
  const activeSynergies = detectActiveSynergies(state.towers as any[]);
  const rangeAuras = state.towers.filter((tower) => tower.branches).flatMap((tower) => {
    const stats = getTowerStats(tower);
    return stats.aura === 'range' ? [{ tower, range: stats.range, bonus: stats.auraBonus }] : [];
  });

  for (const tower of state.towers) {
    const def = TOWER_DEFS[(tower.type || tower.defId) as keyof typeof TOWER_DEFS];
    if (!def) continue;

    const stats = getTowerStats(tower);

    // Get synergy modifiers for this tower
    const synergyModifiers = getTowerSynergyModifiers(tower as any, state.towers as any[]) as any;
    const supportBuffModifiers = supportBuffState
      ? (applySupportBuffsToTower(supportBuffState, tower as any) as any)
      : { fireRateMultiplier: 1, damageMultiplier: 1, rangeMultiplier: 1 };

    // Apply synergy modifiers to tower stats
    let damageMultiplier = 1;
    let fireRateMultiplier = 1;
    let effectiveDamage = (stats as any).damage || 0;
    let effectiveFireRate = (stats as any).fireRate || 1;
    let effectivePoisonDamage = (stats as any).poisonDamage || 0;
    let effectivePoisonDuration = (stats as any).poisonDuration || 0;
    let effectiveRange = (stats as any).range || 0;
    const effectiveSlowAmount = (stats as any).slowAmount || 0;

    // Damage multiplier from synergies (Tank+DPS, Sniper Team)
    if (synergyModifiers.damageMultiplier) {
      damageMultiplier *= synergyModifiers.damageMultiplier;
    }

    // Skill tree damage multiplier (sharpshooting, ultimate_weapon)
    if (skillModifiers.damageMultiplier) {
      damageMultiplier *= skillModifiers.damageMultiplier;
    }

    // Fire rate multiplier from synergies (Support Boost, Crystal Resonance)
    if (synergyModifiers.fireRateMultiplier) {
      fireRateMultiplier *= synergyModifiers.fireRateMultiplier;
    }

    // Skill tree fire rate multiplier (swift_deploy, ultimate_weapon)
    if (skillModifiers.fireRateMultiplier) {
      fireRateMultiplier *= skillModifiers.fireRateMultiplier;
    }

    // Apply weather fire rate modifier
    const weatherFireRateMult = weatherEffects.towerFireRateMultiplier || 1;
    fireRateMultiplier *= weatherFireRateMult;

    // Apply commander fire rate modifier
    const commanderFireRateMult = commanderEffects.towerFireRateMultiplier || 1;
    fireRateMultiplier *= commanderFireRateMult;

    for (const source of rangeAuras) {
      if (source.tower !== tower && Math.hypot(source.tower.x - tower.x, source.tower.y - tower.y) <= source.range) {
        effectiveRange *= 1 + source.bonus / 100;
        break;
      }
    }

    // Skill tree range bonus (eagle_eye)
    if (skillModifiers.rangeMultiplier) {
      effectiveRange *= skillModifiers.rangeMultiplier;
    }

    // Support tower buffs (speedBoost, damageAmp, rangeExtend)
    if (supportBuffModifiers.fireRateMultiplier) {
      fireRateMultiplier *= supportBuffModifiers.fireRateMultiplier;
    }
    if (supportBuffModifiers.damageMultiplier) {
      damageMultiplier *= supportBuffModifiers.damageMultiplier;
    }
    if (supportBuffModifiers.rangeMultiplier) {
      effectiveRange *= supportBuffModifiers.rangeMultiplier;
    }

    effectiveDamage *= damageMultiplier;
    effectiveFireRate *= fireRateMultiplier;
    if (effectiveRange > 0) {
      tower._effectiveRange = effectiveRange;
    }

    // Poison Stack: increased poison damage and tick rate
    if (synergyModifiers.poisonDamageMultiplier) {
      effectivePoisonDamage *= synergyModifiers.poisonDamageMultiplier;
    }
    if (synergyModifiers.poisonTickRate) {
      effectivePoisonDuration *= synergyModifiers.poisonTickRate;
    }

    // Skill tree poison bonus (toxic_cloud)
    if (skillModifiers.poisonDamageMultiplier) {
      effectivePoisonDamage *= skillModifiers.poisonDamageMultiplier;
    }

    // Ice tower slow bonus (frozen_veins)
    const iceSlowBonus = skillModifiers.iceSlowBonus || 1;
    const finalSlowAmount = effectiveSlowAmount > 0 ? effectiveSlowAmount * iceSlowBonus : 0;

    // Store effective stats on tower for rendering
    tower._synergyDamage = effectiveDamage;
    tower._synergyFireRate = effectiveFireRate;
    tower._synergyModifiers = { ...synergyModifiers, ...skillModifiers, ...supportBuffModifiers };

    tower.muzzleFlash = Math.max(0, (tower.muzzleFlash || 0) - dt * 2.5);
    tower.cooldown = Math.max(0, tower.cooldown - dt);

    // Check if tower is disabled (e.g., from tower malfunction event)
    if (tower._disabled) {
      const now = performance.now() / 1000;
      if (now >= (tower._disableEnd || Infinity)) {
        tower._disabled = false;
        delete tower._disableEnd;
      } else {
        tower.target = null;
        continue;
      }
    }

    let bestEnemy: any = null;
    let bestScore = -Infinity;

    const enemiesInRange = spatialGrid
      ? queryRadius(spatialGrid, tower.x, tower.y, effectiveRange)
      : state.enemies;
    for (const enemy of enemiesInRange) {
      if (enemy.dead || enemy.reachedEnd) continue;

      const dx = enemy.x - tower.x;
      const dy = enemy.y - tower.y;
      const distance = Math.hypot(dx, dy);
      const detectionRange = enemy.invisible && !stats.seeInvisible ? effectiveRange * 0.55 : effectiveRange;
      if (distance > detectionRange) continue;

      const progress = enemy.waypointIdx ?? enemy.wpIndex ?? 0;
      const score = progress * 1000 - distance;
      if (score > bestScore) {
        bestScore = score;
        bestEnemy = enemy;
      }
    }

    if (!bestEnemy) {
      tower.target = null;
      continue;
    }

    tower.target = bestEnemy.id;

    const desiredAngle = Math.atan2(bestEnemy.y - tower.y, bestEnemy.x - tower.x);
    tower.barrelAngle = lerpAngle(tower.barrelAngle, desiredAngle, Math.min(1, dt * 10));

    if (tower.cooldown > 0) continue;

    state.projectiles.push({
      id: uid(),
      x: tower.x,
      y: tower.y,
      targetId: bestEnemy.id,
      tx: bestEnemy.x,
      ty: bestEnemy.y,
      towerType: def.id,
      speed: (stats as any).bulletSpeed || (stats as any).projectileSpeed || 280,
      damage: effectiveDamage,
      splash: !!(stats as any).splash || !!(stats as any).splashRadius,
      splashRadius: (stats as any).splashRadius || (stats as any).splash || 0,
      color: def.bulletColor,
      radius: def.id === 'basic' ? 4 : 6,
      slowAmount: finalSlowAmount,
      slowDuration: (stats as any).slowDuration || 0,
      poisonDamage: effectivePoisonDamage,
      poisonDuration: effectivePoisonDuration,
      stunDuration: stats.stunDuration || 0,
      aoeStun: stats.aoeStun || false,
      armorPierce: stats.armorPierce || 0,
      ignoreShield: stats.ignoreShield || false,
      trueDamage: stats.trueDamage || false,
      oneShotWeak: stats.oneShotWeak || false,
      chainLightning: stats.chainLightning || false,
      pierce: stats.pierce || 0,
      isCrit: ((skillModifiers.critChance || 0) + (stats.critChance || 0) / 100) > Math.random(),
      critMultiplier: stats.critDamage ? 1 + stats.critDamage / 100 : skillModifiers.critDamage || 2,
      // Skill tree: time warp (every 3rd shot slows)
      timeWarpSlow: checkTimeWarpShot(skillTree, tower.id),
    });

    tower.cooldown = 1 / effectiveFireRate;
    tower.muzzleFlash = 1;
    emitImpactSpark(state.particles, tower.x, tower.y, def.bulletColor);
    playSfx('tower_fire', { volume: 0.35 });
  }

  // Store active synergies on state for rendering
  (state as any).activeSynergies = activeSynergies;
}
