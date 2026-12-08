import type {
  JournalEntry,
  MarketFeedStatus,
  PaperAccount,
  Position,
  Trade,
  VideoCourse,
} from '../../../server/types';

export interface LiveInstrumentRow {
  symbol: string;
  name: string;
  assetClass: string;
  price: number | null;
  prevClose: number | null;
  changePct: number | null;
  high24h: number | null;
  low24h: number | null;
  volume: string | null;
  feedStatus: MarketFeedStatus;
  providerName: string;
  feedTier: string;
  dataTimestamp: string | null;
  sessionNote: string;
}

export interface PortfolioPayload {
  snapshot: {
    account: PaperAccount;
    equity: number;
    unrealizedPnl: number;
    exposure: number;
    buyingPower: number;
    openPositionsCount: number;
    closedTradesCount: number;
    winRate: number;
    hasStaleMarks: boolean;
    lastPriceTimestamp: string | null;
  };
  openPositions: Position[];
  closedPositions: Position[];
  trades: Trade[];
  equityCurve: { label: string; equity: number }[];
}

export interface CourseCatalogRow extends VideoCourse {
  thumbnailUrl?: string;
  moduleCount: number;
  lessonCount: number;
  totalDurationMinutes: number;
  enrolled: boolean;
  completedLessonIds: string[];
}

export interface JournalSummaryPayload {
  entries: JournalEntry[];
  analytics?: {
    totalEntries?: number;
    winRate?: number;
    avgExecutionQuality?: number;
    followedPlanPct?: number;
  };
}

export interface UnreviewedTradeRow {
  positionId: string;
  symbol: string;
  direction: 'buy' | 'sell';
  qty: number;
  entryPrice: number;
  exitPrice?: number;
  realizedPnl: number;
  rMultiple?: number;
  openedAt: string;
  closedAt?: string;
}

export interface CommunityPostRow {
  id: string;
  channelId: string;
  authorHandle: string;
  authorDisplayName: string;
  title: string;
  body: string;
  setupTag: string;
  likesUserIds: string[];
  comments: { id: string }[];
  createdAt: string;
}

export interface LeaderboardEntryRow {
  isSelf?: boolean;
  handle: string;
  displayName: string;
  tradesCount: number;
  winRate: number;
  realizedPnl: number;
  returnPct: number;
  riskAdjustedScore: number;
}

export type OverviewCardId =
  | 'hero'
  | 'market-0'
  | 'market-1'
  | 'market-2'
  | 'market-3'
  | 'perf-main'
  | 'perf-stats'
  | 'perf-cash'
  | 'ws-desk'
  | 'ws-portfolio'
  | 'ws-courses'
  | 'ws-journal'
  | 'ws-community'
  | 'final';

export const OVERVIEW_CARD_ORDER: OverviewCardId[] = [
  'hero',
  'market-0',
  'market-1',
  'market-2',
  'market-3',
  'perf-main',
  'perf-stats',
  'perf-cash',
  'ws-desk',
  'ws-portfolio',
  'ws-courses',
  'ws-journal',
  'ws-community',
  'final',
];

export const OVERVIEW_CARD_LABELS: Record<OverviewCardId, string> = {
  hero: 'Overview',
  'market-0': 'Market 01',
  'market-1': 'Market 02',
  'market-2': 'Market 03',
  'market-3': 'Market 04',
  'perf-main': 'Equity Curve',
  'perf-stats': 'Discipline',
  'perf-cash': 'Capital',
  'ws-desk': 'Trading Desk',
  'ws-portfolio': 'Portfolio',
  'ws-courses': 'Courses',
  'ws-journal': 'Journal',
  'ws-community': 'Community',
  final: 'Launch',
};

export interface CardSpec {
  id: OverviewCardId;
  pxWidth: number;
  pxHeight: number;
  cornerRadius: number;
  surfaceTone: 'primary' | 'secondary' | 'silver';
}

export interface CardPose {
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  opacity: number;
  contentOpacity: number;
  orbitFocus: number;
}

export interface SceneAtmosphereState {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
  haloIntensity: number;
  rimIntensity: number;
  particleDrift: number;
  distortion: number;
  ringRotation: number;
}

export interface SceneCheckpoint {
  id: 'scene-01' | 'scene-02' | 'scene-03' | 'scene-04' | 'scene-05';
  label: string;
  cardId: OverviewCardId;
  progress: number;
}

const totalSteps = OVERVIEW_CARD_ORDER.length - 1;

export const SCENE_CHECKPOINTS: SceneCheckpoint[] = [
  { id: 'scene-01', label: 'Hero', cardId: 'hero', progress: 0 / totalSteps },
  { id: 'scene-02', label: 'Markets', cardId: 'market-0', progress: 1 / totalSteps },
  { id: 'scene-03', label: 'Performance', cardId: 'perf-main', progress: 5 / totalSteps },
  { id: 'scene-04', label: 'Workspace', cardId: 'ws-desk', progress: 8 / totalSteps },
  { id: 'scene-05', label: 'Launch', cardId: 'final', progress: 13 / totalSteps },
];

export const CARD_SPECS: Record<OverviewCardId, CardSpec> = {
  hero: {
    id: 'hero',
    pxWidth: 740,
    pxHeight: 480,
    cornerRadius: 0.3,
    surfaceTone: 'silver',
  },
  'market-0': {
    id: 'market-0',
    pxWidth: 430,
    pxHeight: 470,
    cornerRadius: 0.28,
    surfaceTone: 'primary',
  },
  'market-1': {
    id: 'market-1',
    pxWidth: 430,
    pxHeight: 470,
    cornerRadius: 0.28,
    surfaceTone: 'secondary',
  },
  'market-2': {
    id: 'market-2',
    pxWidth: 430,
    pxHeight: 470,
    cornerRadius: 0.28,
    surfaceTone: 'primary',
  },
  'market-3': {
    id: 'market-3',
    pxWidth: 430,
    pxHeight: 470,
    cornerRadius: 0.28,
    surfaceTone: 'secondary',
  },
  'perf-main': {
    id: 'perf-main',
    pxWidth: 590,
    pxHeight: 475,
    cornerRadius: 0.3,
    surfaceTone: 'silver',
  },
  'perf-stats': {
    id: 'perf-stats',
    pxWidth: 410,
    pxHeight: 455,
    cornerRadius: 0.28,
    surfaceTone: 'primary',
  },
  'perf-cash': {
    id: 'perf-cash',
    pxWidth: 410,
    pxHeight: 455,
    cornerRadius: 0.28,
    surfaceTone: 'secondary',
  },
  'ws-desk': {
    id: 'ws-desk',
    pxWidth: 450,
    pxHeight: 485,
    cornerRadius: 0.28,
    surfaceTone: 'silver',
  },
  'ws-portfolio': {
    id: 'ws-portfolio',
    pxWidth: 450,
    pxHeight: 485,
    cornerRadius: 0.28,
    surfaceTone: 'primary',
  },
  'ws-courses': {
    id: 'ws-courses',
    pxWidth: 450,
    pxHeight: 485,
    cornerRadius: 0.28,
    surfaceTone: 'secondary',
  },
  'ws-journal': {
    id: 'ws-journal',
    pxWidth: 450,
    pxHeight: 485,
    cornerRadius: 0.28,
    surfaceTone: 'primary',
  },
  'ws-community': {
    id: 'ws-community',
    pxWidth: 450,
    pxHeight: 485,
    cornerRadius: 0.28,
    surfaceTone: 'secondary',
  },
  final: {
    id: 'final',
    pxWidth: 700,
    pxHeight: 475,
    cornerRadius: 0.3,
    surfaceTone: 'silver',
  },
};
