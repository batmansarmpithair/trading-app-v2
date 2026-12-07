import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Logical,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellPlus,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Lock,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CandlePoint,
  ChartDrawing,
  DeskWorkspacePreferences,
  MarketFeedStatus,
  Order,
  OrderSide,
  OrderType,
  Position,
  PriceAlert,
  Trade,
} from '../../../server/types';
import { formatDataTimestamp, formatPct, formatPrice } from '../../../utils/format';
import type { LiveInstrumentRow } from '../DashboardView';
import { FeedStatusBadge } from '../FeedStatusBadge';
import {
  ChartBar,
  DrawingToolKind,
  calcBollingerPoints,
  calcEmaPoints,
  calcMacdPoints,
  calcRsiPoints,
  calcSmaPoints,
  calcVwapPoints,
  toUniqueSortedChartBars,
} from './deskTypes';

interface LightweightChartCanvasProps {
  symbol: string;
  instrument?: LiveInstrumentRow;
  allInstruments: LiveInstrumentRow[];
  candles: CandlePoint[];
  compareSymbol: string | null;
  compareCandles: CandlePoint[];
  workspace: DeskWorkspacePreferences;
  drawMode: DrawingToolKind;
  onSetDrawMode: (mode: DrawingToolKind) => void;
  magnifyMode: boolean;
  onSetMagnifyMode: (active: boolean) => void;
  zoomCommand: { id: number; action: 'in' | 'out' | 'reset' } | null;
  drawings: ChartDrawing[];
  showDrawings?: boolean;
  onToggleShowDrawings?: () => void;
  crosshairLocked?: boolean;
  onToggleCrosshairLock?: () => void;
  onClearDrawings?: () => void;
  onZoomReset?: () => void;
  onCreateQuickAlert?: (condition: 'above' | 'below', price: number) => Promise<void>;
  onPrefillOrder?: (intent: {
    side: OrderSide;
    type: OrderType;
    qty?: number;
    limitPrice?: number;
    stopPrice?: number;
    openTicket?: boolean;
  }) => void;
  onToggleLogScale?: () => void;
  onToggleAutoScale?: () => void;
  onOpenChartSettings?: () => void;
  onNotify?: (msg: string) => void;
  onCreateDrawing: (payload: {
    kind: Exclude<DrawingToolKind, 'none' | 'measure'>;
    p1: { index: number; price: number; timestamp?: number };
    p2?: { index: number; price: number; timestamp?: number };
    label?: string;
  }) => Promise<void>;
  onDeleteDrawing: (id: string) => Promise<void>;
  onSelectSymbol: (symbol: string) => void;
  openPositions: Position[];
  pendingOrders: Order[];
  symbolTrades: Trade[];
  symbolAlerts: PriceAlert[];
  liveMark: number | null;
  feedStatus: MarketFeedStatus;
  providerName: string;
  dataTimestamp: string | null;
  sessionNote: string;
  chartLoading: boolean;
  feedError?: string;
  isFullscreen?: boolean;
}

interface HoverLegend {
  bar: ChartBar;
  sma?: number;
  ema?: number;
  bbUpper?: number;
  bbLower?: number;
  vwap?: number;
  rsi?: number;
  macd?: number;
  comparePct?: number;
}

interface PendingAnchor {
  index: number;
  price: number;
  timestamp: number;
}

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
const TV_RANGES = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', 'All'] as const;
type TvRangeKey = (typeof TV_RANGES)[number];

export const LightweightChartCanvas: React.FC<LightweightChartCanvasProps> = ({
  symbol,
  instrument,
  allInstruments,
  candles,
  compareSymbol,
  compareCandles,
  workspace,
  drawMode,
  onSetDrawMode,
  magnifyMode,
  onSetMagnifyMode,
  zoomCommand,
  drawings,
  showDrawings = true,
  onToggleShowDrawings,
  crosshairLocked = false,
  onToggleCrosshairLock,
  onClearDrawings,
  onZoomReset,
  onCreateQuickAlert,
  onPrefillOrder,
  onToggleLogScale,
  onToggleAutoScale,
  onOpenChartSettings,
  onNotify,
  onCreateDrawing,
  onDeleteDrawing,
  onSelectSymbol,
  openPositions,
  pendingOrders,
  symbolTrades,
  symbolAlerts,
  liveMark,
  feedStatus,
  providerName,
  dataTimestamp,
  sessionNote,
  chartLoading,
  feedError,
  isFullscreen = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const smaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<'Line'> | null>(null);
  const vwapRef = useRef<ISeriesApi<'Line'> | null>(null);
  const compareRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdLineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSignalRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersApiRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastFitKeyRef = useRef<string>('');

  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 500 });
  const [hoverLegend, setHoverLegend] = useState<HoverLegend | null>(null);
  const [anchor, setAnchor] = useState<PendingAnchor | null>(null);
  const [cursorPoint, setCursorPoint] = useState<PendingAnchor | null>(null);
  const [measureBox, setMeasureBox] = useState<{
    p1: PendingAnchor;
    p2: PendingAnchor;
  } | null>(null);
  const [magnifyRect, setMagnifyRect] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    price: number;
  } | null>(null);
  const [quickQty, setQuickQty] = useState('0.02');
  const [indicatorsCollapsed, setIndicatorsCollapsed] = useState(false);
  const [activeRange, setActiveRange] = useState<TvRangeKey | null>(null);
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString('en-GB', { hour12: false })
  );
  const [layoutTick, setLayoutTick] = useState(0);

  const bars = useMemo(() => toUniqueSortedChartBars(candles), [candles]);
  const compareBars = useMemo(
    () => toUniqueSortedChartBars(compareCandles),
    [compareCandles]
  );

  const smaPoints = useMemo(
    () => (workspace.indicators.sma20 ? calcSmaPoints(bars, 20) : []),
    [bars, workspace.indicators.sma20]
  );
  const emaPoints = useMemo(
    () => (workspace.indicators.ema20 ? calcEmaPoints(bars, 20) : []),
    [bars, workspace.indicators.ema20]
  );
  const bbPoints = useMemo(
    () =>
      workspace.indicators.bb
        ? calcBollingerPoints(bars, 20, 2)
        : { upper: [], lower: [] },
    [bars, workspace.indicators.bb]
  );
  const vwapPoints = useMemo(
    () => (workspace.indicators.vwap ? calcVwapPoints(bars) : []),
    [bars, workspace.indicators.vwap]
  );
  const rsiPoints = useMemo(
    () => (workspace.indicators.subPane === 'rsi' ? calcRsiPoints(bars, 14) : []),
    [bars, workspace.indicators.subPane]
  );
  const macdPoints = useMemo(
    () =>
      workspace.indicators.subPane === 'macd'
        ? calcMacdPoints(bars)
        : { macd: [], signal: [], hist: [] },
    [bars, workspace.indicators.subPane]
  );

  // Reset pending drawing anchor or magnify box when switching symbol or mode
  useEffect(() => {
    setAnchor(null);
    setCursorPoint(null);
    if (drawMode === 'measure') setMeasureBox(null);
  }, [symbol, drawMode]);

  useEffect(() => {
    setMeasureBox(null);
    setContextMenu(null);
    setActiveRange(null);
  }, [symbol]);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockLabel(new Date().toLocaleTimeString('en-GB', { hour12: false }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!magnifyMode) setMagnifyRect(null);
  }, [magnifyMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (magnifyRect || magnifyMode) {
          setMagnifyRect(null);
          onSetMagnifyMode(false);
        } else if (anchor) {
          setAnchor(null);
          setCursorPoint(null);
        } else if (measureBox) {
          setMeasureBox(null);
        } else if (drawMode !== 'none') {
          onSetDrawMode('none');
        }
      }
    };
    const onDocClick = () => {
      setContextMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDocClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDocClick);
    };
  }, [
    anchor,
    contextMenu,
    drawMode,
    magnifyMode,
    magnifyRect,
    measureBox,
    onSetDrawMode,
    onSetMagnifyMode,
  ]);

  // Mount & configure Lightweight Charts instance whenever chartType or subPane structure changes
  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return;

    const chart = createChart(host, {
      width: host.clientWidth || 800,
      height: host.clientHeight || 500,
      layout: {
        background: { type: ColorType.Solid, color: '#06090F' },
        textColor: '#94A3B8',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
        panes: {
          separatorColor: 'rgba(255,255,255,0.08)',
          separatorHoverColor: 'rgba(212,175,55,0.45)',
          enableResize: true,
        },
      },
      grid: {
        vertLines: {
          color: workspace.chartSettings.showGrid
            ? 'rgba(255, 255, 255, 0.04)'
            : 'transparent',
        },
        horzLines: {
          color: workspace.chartSettings.showGrid
            ? 'rgba(255, 255, 255, 0.04)'
            : 'transparent',
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(212, 175, 55, 0.42)',
          labelBackgroundColor: '#131C2B',
        },
        horzLine: {
          color: 'rgba(212, 175, 55, 0.42)',
          labelBackgroundColor: '#131C2B',
        },
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        autoScale: workspace.chartSettings.autoScale,
        mode: workspace.chartSettings.logScale
          ? PriceScaleMode.Logarithmic
          : PriceScaleMode.Normal,
        scaleMargins: {
          top: 0.14,
          bottom: workspace.indicators.volume ? 0.24 : 0.14,
        },
      },
      leftPriceScale: {
        visible: false,
        borderColor: 'rgba(255, 255, 255, 0.08)',
        mode: PriceScaleMode.Percentage,
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 8,
      },
    });

    let mainSeries: ISeriesApi<SeriesType>;
    if (workspace.chartType === 'candles') {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#10B981',
        downColor: '#EF4444',
        borderUpColor: '#10B981',
        borderDownColor: '#EF4444',
        wickUpColor: '#10B981',
        wickDownColor: '#EF4444',
      });
    } else if (workspace.chartType === 'hollow') {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: 'transparent',
        downColor: '#EF4444',
        borderUpColor: '#10B981',
        borderDownColor: '#EF4444',
        wickUpColor: '#10B981',
        wickDownColor: '#EF4444',
      });
    } else if (workspace.chartType === 'bars') {
      mainSeries = chart.addSeries(BarSeries, {
        upColor: '#10B981',
        downColor: '#EF4444',
        thinBars: false,
      });
    } else if (workspace.chartType === 'line') {
      mainSeries = chart.addSeries(LineSeries, {
        color: '#D4AF37',
        lineWidth: 2,
      });
    } else {
      mainSeries = chart.addSeries(AreaSeries, {
        lineColor: '#D4AF37',
        topColor: 'rgba(212, 175, 55, 0.25)',
        bottomColor: 'rgba(212, 175, 55, 0.01)',
        lineWidth: 2,
      });
    }

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const smaSeries = chart.addSeries(LineSeries, {
      color: '#5B8DEF',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const emaSeries = chart.addSeries(LineSeries, {
      color: '#D4AF37',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const bbUpperSeries = chart.addSeries(LineSeries, {
      color: 'rgba(148, 163, 184, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const bbLowerSeries = chart.addSeries(LineSeries, {
      color: 'rgba(148, 163, 184, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const vwapSeries = chart.addSeries(LineSeries, {
      color: '#C084FC',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const compareSeries = chart.addSeries(LineSeries, {
      color: '#F59E0B',
      lineWidth: 2,
      priceScaleId: 'left',
      priceLineVisible: false,
    });

    let rsiSeries: ISeriesApi<'Line'> | null = null;
    let macdLineSeries: ISeriesApi<'Line'> | null = null;
    let macdSignalSeries: ISeriesApi<'Line'> | null = null;
    let macdHistSeries: ISeriesApi<'Histogram'> | null = null;

    if (workspace.indicators.subPane === 'rsi') {
      rsiSeries = chart.addSeries(
        LineSeries,
        {
          color: '#5B8DEF',
          lineWidth: 2,
          priceLineVisible: false,
        },
        1
      );
      rsiSeries.createPriceLine({
        price: 70,
        color: 'rgba(239, 68, 68, 0.35)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'OB',
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: 'rgba(16, 185, 129, 0.35)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'OS',
      });
    } else if (workspace.indicators.subPane === 'macd') {
      macdHistSeries = chart.addSeries(
        HistogramSeries,
        {
          priceLineVisible: false,
          lastValueVisible: false,
        },
        1
      );
      macdLineSeries = chart.addSeries(
        LineSeries,
        {
          color: '#5B8DEF',
          lineWidth: 1,
          priceLineVisible: false,
        },
        1
      );
      macdSignalSeries = chart.addSeries(
        LineSeries,
        {
          color: '#D4AF37',
          lineWidth: 1,
          priceLineVisible: false,
        },
        1
      );
    }

    const panes = chart.panes();
    if (panes.length > 1) {
      panes[0].setStretchFactor(0.77);
      panes[1].setStretchFactor(0.23);
    }

    const markersApi = createSeriesMarkers(mainSeries, []);

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    volumeSeriesRef.current = volumeSeries;
    smaSeriesRef.current = smaSeries;
    emaSeriesRef.current = emaSeries;
    bbUpperRef.current = bbUpperSeries;
    bbLowerRef.current = bbLowerSeries;
    vwapRef.current = vwapSeries;
    compareRef.current = compareSeries;
    rsiRef.current = rsiSeries;
    macdLineRef.current = macdLineSeries;
    macdSignalRef.current = macdSignalSeries;
    macdHistRef.current = macdHistSeries;
    markersApiRef.current = markersApi;
    priceLinesRef.current = [];
    lastFitKeyRef.current = '';

    const handleVisibleRangeChange = () => {
      setLayoutTick((t) => t + 1);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleRangeChange);

    const resizeObs = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      chart.resize(Math.floor(rect.width), Math.floor(rect.height));
      setCanvasSize({
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      });
      setLayoutTick((t) => t + 1);
    });
    resizeObs.observe(host);

    return () => {
      resizeObs.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleRangeChange);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      markersApiRef.current = null;
    };
  }, [workspace.chartType, workspace.indicators.subPane]);

  // Apply dynamic display options (grid, autoScale, logScale, compare left scale) without rebuilding chart
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      grid: {
        vertLines: {
          color: workspace.chartSettings.showGrid
            ? 'rgba(255, 255, 255, 0.04)'
            : 'transparent',
        },
        horzLines: {
          color: workspace.chartSettings.showGrid
            ? 'rgba(255, 255, 255, 0.04)'
            : 'transparent',
        },
      },
      crosshair: {
        mode: crosshairLocked ? CrosshairMode.Magnet : CrosshairMode.Normal,
      },
      rightPriceScale: {
        autoScale: workspace.chartSettings.autoScale,
        mode: workspace.chartSettings.logScale
          ? PriceScaleMode.Logarithmic
          : PriceScaleMode.Normal,
        scaleMargins: {
          top: 0.14,
          bottom: workspace.indicators.volume ? 0.24 : 0.14,
        },
      },
      leftPriceScale: {
        visible: Boolean(compareSymbol && compareBars.length > 0),
        mode: PriceScaleMode.Percentage,
      },
    });
  }, [
    crosshairLocked,
    workspace.chartSettings.showGrid,
    workspace.chartSettings.autoScale,
    workspace.chartSettings.logScale,
    workspace.indicators.volume,
    compareSymbol,
    compareBars.length,
  ]);

  // Enable free vertical mouse-drag panning on the main chart pane (up/down movement)
  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return;

    let active = false;
    let startY = 0;
    let initialRange: { from: number; to: number } | null = null;
    let paneHeight = 360;

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || drawMode !== 'none') return;
      const chart = chartRef.current;
      if (!chart) return;

      const rect = host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rightAxisWidth = Math.max(48, chart.priceScale('right').width());
      const subPaneActive = workspace.indicators.subPane !== 'none';
      const mainPaneLimit = subPaneActive ? rect.height * 0.77 : rect.height - 26;

      // Preserve native axis dragging & sub-pane separator resizing
      if (x >= rect.width - rightAxisWidth || y >= mainPaneLimit - 4) return;

      const priceScale = chart.priceScale('right');
      let range = priceScale.getVisibleRange();
      if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) {
        const series = mainSeriesRef.current;
        const pTop = series?.coordinateToPrice(0);
        const pBot = series?.coordinateToPrice(mainPaneLimit);
        if (
          pTop !== null &&
          pTop !== undefined &&
          pBot !== null &&
          pBot !== undefined &&
          Number.isFinite(Number(pTop)) &&
          Number.isFinite(Number(pBot)) &&
          Number(pTop) > Number(pBot)
        ) {
          range = { from: Number(pBot), to: Number(pTop) };
        }
      }
      if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) {
        return;
      }

      active = true;
      startY = e.clientY;
      initialRange = range;
      paneHeight = Math.max(120, mainPaneLimit);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!active || !initialRange) return;
      const chart = chartRef.current;
      if (!chart) return;

      const dy = e.clientY - startY;
      if (Math.abs(dy) < 2) return;

      const priceScale = chart.priceScale('right');
      if (workspace.chartSettings.logScale) {
        const safeFrom = Math.max(1e-9, initialRange.from);
        const safeTo = Math.max(safeFrom * 1.0001, initialRange.to);
        const ratio = Math.pow(safeTo / safeFrom, dy / paneHeight);
        priceScale.setVisibleRange({
          from: safeFrom * ratio,
          to: safeTo * ratio,
        });
      } else {
        const span = initialRange.to - initialRange.from;
        if (span <= 0) return;
        const deltaPrice = (dy / paneHeight) * span;
        priceScale.setVisibleRange({
          from: initialRange.from + deltaPrice,
          to: initialRange.to + deltaPrice,
        });
      }
      setLayoutTick((t) => t + 1);
    };

    const onMouseUp = () => {
      active = false;
      initialRange = null;
    };

    host.addEventListener('mousedown', onMouseDown, { capture: true });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', onMouseUp);

    return () => {
      host.removeEventListener('mousedown', onMouseDown, { capture: true });
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
    };
  }, [drawMode, workspace.indicators.subPane, workspace.chartSettings.logScale]);

  // Execute Magnifier Zoom In / Zoom Out / Reset commands
  useEffect(() => {
    if (!zoomCommand) return;
    const chart = chartRef.current;
    if (!chart) return;

    const timeScale = chart.timeScale();
    const priceScale = chart.priceScale('right');

    if (zoomCommand.action === 'reset') {
      priceScale.setAutoScale(true);
      priceScale.applyOptions({ autoScale: workspace.chartSettings.autoScale });
      timeScale.fitContent();
      setLayoutTick((t) => t + 1);
      return;
    }

    const logical = timeScale.getVisibleLogicalRange();
    if (logical) {
      const span = Math.max(2, logical.to - logical.from);
      const targetSpan =
        zoomCommand.action === 'in'
          ? Math.max(6, span * 0.72)
          : Math.min(Math.max(bars.length * 1.4, 80), span * 1.38);

      const nearRight = bars.length > 0 && logical.to >= bars.length - 4;
      if (nearRight) {
        timeScale.setVisibleLogicalRange({
          from: logical.to - targetSpan,
          to: logical.to,
        });
      } else {
        const mid = (logical.from + logical.to) / 2;
        timeScale.setVisibleLogicalRange({
          from: mid - targetSpan / 2,
          to: mid + targetSpan / 2,
        });
      }
    }

    if (!priceScale.options().autoScale) {
      const pRange = priceScale.getVisibleRange();
      if (pRange && Number.isFinite(pRange.from) && Number.isFinite(pRange.to)) {
        const pSpan = pRange.to - pRange.from;
        const pMid = (pRange.from + pRange.to) / 2;
        const pFactor = zoomCommand.action === 'in' ? 0.78 : 1.28;
        if (pSpan > 0) {
          priceScale.setVisibleRange({
            from: pMid - (pSpan * pFactor) / 2,
            to: pMid + (pSpan * pFactor) / 2,
          });
        }
      }
    }

    setLayoutTick((t) => t + 1);
  }, [zoomCommand, bars.length, workspace.chartSettings.autoScale]);

  // Crosshair legend subscription bound to latest series arrays
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const smaMap = new Map(smaPoints.map((p) => [Number(p.time), p.value]));
    const emaMap = new Map(emaPoints.map((p) => [Number(p.time), p.value]));
    const bbU = new Map(bbPoints.upper.map((p) => [Number(p.time), p.value]));
    const bbL = new Map(bbPoints.lower.map((p) => [Number(p.time), p.value]));
    const vwapMap = new Map(vwapPoints.map((p) => [Number(p.time), p.value]));
    const rsiMap = new Map(rsiPoints.map((p) => [Number(p.time), p.value]));
    const macdMap = new Map(macdPoints.macd.map((p) => [Number(p.time), p.value]));
    const barByTime = new Map(bars.map((b) => [Number(b.time), b]));

    const handler = (param: { time?: unknown }) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoverLegend(null);
        return;
      }
      const b = barByTime.get(param.time);
      if (!b) {
        setHoverLegend(null);
        return;
      }
      setHoverLegend({
        bar: b,
        sma: smaMap.get(param.time),
        ema: emaMap.get(param.time),
        bbUpper: bbU.get(param.time),
        bbLower: bbL.get(param.time),
        vwap: vwapMap.get(param.time),
        rsi: rsiMap.get(param.time),
        macd: macdMap.get(param.time),
      });
    };

    chart.subscribeCrosshairMove(handler);
    return () => {
      chart.unsubscribeCrosshairMove(handler);
    };
  }, [bars, smaPoints, emaPoints, bbPoints, vwapPoints, rsiPoints, macdPoints]);

  // Push price, volume, indicator, and comparison series data
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;

    if (workspace.chartType === 'line' || workspace.chartType === 'area') {
      mainSeries.setData(
        bars.map((b) => ({ time: b.time, value: b.close }))
      );
    } else {
      mainSeries.setData(
        bars.map((b) => ({
          time: b.time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      );
    }

    volumeSeriesRef.current?.setData(
      workspace.indicators.volume
        ? bars.map((b) => ({
            time: b.time,
            value: b.volume,
            color:
              b.close >= b.open
                ? 'rgba(16, 185, 129, 0.34)'
                : 'rgba(239, 68, 68, 0.34)',
          }))
        : []
    );

    smaSeriesRef.current?.setData(smaPoints);
    emaSeriesRef.current?.setData(emaPoints);
    bbUpperRef.current?.setData(bbPoints.upper);
    bbLowerRef.current?.setData(bbPoints.lower);
    vwapRef.current?.setData(vwapPoints);

    if (compareSymbol && compareBars.length > 0 && bars.length > 0) {
      const startTime = Number(bars[0].time);
      const filteredCompare = compareBars.filter((c) => Number(c.time) >= startTime);
      const baseClose = filteredCompare[0]?.close ?? compareBars[0].close;
      compareRef.current?.setData(
        filteredCompare.map((c) => ({
          time: c.time,
          value: baseClose > 0 ? ((c.close - baseClose) / baseClose) * 100 : 0,
        }))
      );
    } else {
      compareRef.current?.setData([]);
    }

    rsiRef.current?.setData(rsiPoints);
    macdHistRef.current?.setData(macdPoints.hist);
    macdLineRef.current?.setData(macdPoints.macd);
    macdSignalRef.current?.setData(macdPoints.signal);

    // Trade fill markers on main series
    if (markersApiRef.current && bars.length > 0) {
      const barTimes = bars.map((b) => Number(b.time));
      const markers = symbolTrades
        .slice(0, 40)
        .map((tr) => {
          const tSec = Math.floor(new Date(tr.executedAt).getTime() / 1000);
          let nearest = barTimes[0];
          let bestDiff = Math.abs(tSec - nearest);
          for (const bt of barTimes) {
            const d = Math.abs(tSec - bt);
            if (d < bestDiff) {
              bestDiff = d;
              nearest = bt;
            }
          }
          return {
            time: nearest as UTCTimestamp,
            position: tr.side === 'buy' ? ('belowBar' as const) : ('aboveBar' as const),
            color: tr.side === 'buy' ? '#10B981' : '#EF4444',
            shape: tr.side === 'buy' ? ('arrowUp' as const) : ('arrowDown' as const),
            text: `${tr.side.toUpperCase()} ${tr.qty}`,
          };
        })
        .sort((a, b) => Number(a.time) - Number(b.time));
      markersApiRef.current.setMarkers(markers);
    }

    const fitKey = `${symbol}:${bars.length > 0 ? Number(bars[0].time) : 0}:${workspace.chartType}:${workspace.indicators.subPane}`;
    if (bars.length > 0 && lastFitKeyRef.current !== fitKey) {
      lastFitKeyRef.current = fitKey;
      chart.timeScale().fitContent();
    }
    setLayoutTick((t) => t + 1);
  }, [
    symbol,
    bars,
    compareSymbol,
    compareBars,
    smaPoints,
    emaPoints,
    bbPoints,
    vwapPoints,
    rsiPoints,
    macdPoints,
    symbolTrades,
    workspace.chartType,
    workspace.indicators.volume,
    workspace.indicators.subPane,
  ]);

  // Price lines for positions, SL/TP, pending orders, and alerts
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    if (!mainSeries) return;

    for (const pl of priceLinesRef.current) {
      try {
        mainSeries.removePriceLine(pl);
      } catch {
        // Ignore stale price line
      }
    }
    priceLinesRef.current = [];

    if (workspace.chartSettings.showPositionLines) {
      for (const pos of openPositions) {
        priceLinesRef.current.push(
          mainSeries.createPriceLine({
            price: pos.entryPrice,
            color: pos.side === 'buy' ? '#10B981' : '#EF4444',
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: `${pos.side.toUpperCase()} ${pos.qty}`,
          })
        );
        if (workspace.chartSettings.showOrderLines && pos.stopLoss) {
          priceLinesRef.current.push(
            mainSeries.createPriceLine({
              price: pos.stopLoss,
              color: '#EF4444',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'SL',
            })
          );
        }
        if (workspace.chartSettings.showOrderLines && pos.takeProfit) {
          priceLinesRef.current.push(
            mainSeries.createPriceLine({
              price: pos.takeProfit,
              color: '#10B981',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'TP',
            })
          );
        }
      }
    }

    if (workspace.chartSettings.showOrderLines) {
      for (const ord of pendingOrders) {
        const triggerPrice = ord.limitPrice ?? ord.stopPrice;
        if (!triggerPrice) continue;
        priceLinesRef.current.push(
          mainSeries.createPriceLine({
            price: triggerPrice,
            color: '#F59E0B',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `${ord.type.toUpperCase()} ${ord.side.toUpperCase()}`,
          })
        );
      }
    }

    for (const alt of symbolAlerts.filter((a) => !a.triggered)) {
      priceLinesRef.current.push(
        mainSeries.createPriceLine({
          price: alt.targetPrice,
          color: '#D4AF37',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `ALERT ${alt.condition === 'above' ? '↑' : '↓'}`,
        })
      );
    }
  }, [
    openPositions,
    pendingOrders,
    symbolAlerts,
    workspace.chartSettings.showPositionLines,
    workspace.chartSettings.showOrderLines,
    workspace.chartType,
    workspace.indicators.subPane,
  ]);

  // Coordinate helpers for SVG drawing overlay
  const pointFromMouse = (e: React.MouseEvent<SVGSVGElement>): PendingAnchor | null => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    const el = containerRef.current;
    if (!chart || !series || !el || bars.length === 0) return null;

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const price = series.coordinateToPrice(y);
    if (price === null || !Number.isFinite(price)) return null;

    const timeScale = chart.timeScale();
    const logical = timeScale.coordinateToLogical(x);
    const idx =
      logical !== null && Number.isFinite(logical)
        ? Math.max(0, Math.min(bars.length - 1, Math.round(Number(logical))))
        : bars.length - 1;
    const tVal = timeScale.coordinateToTime(x);
    const tsSec =
      typeof tVal === 'number'
        ? tVal
        : Number(bars[idx]?.time ?? bars[bars.length - 1].time);

    return {
      index: idx,
      price: Number(price),
      timestamp: tsSec,
    };
  };

  const toCoords = (pt: { index: number; price: number; timestamp?: number }) => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    if (!chart || !series) return null;
    const y = series.priceToCoordinate(pt.price);
    if (y === null || !Number.isFinite(y)) return null;

    const ts = chart.timeScale();
    let x: number | null = null;
    if (typeof pt.timestamp === 'number') {
      const rawSec = pt.timestamp > 1e12 ? Math.floor(pt.timestamp / 1000) : pt.timestamp;
      const byTime = ts.timeToCoordinate(rawSec as UTCTimestamp);
      if (byTime !== null) x = Number(byTime);
    }
    if (x === null) {
      const byLogical = ts.logicalToCoordinate(pt.index as unknown as Logical);
      if (byLogical !== null) x = Number(byLogical);
    }
    if (x === null || !Number.isFinite(x)) return null;
    return { x, y: Number(y) };
  };

  const handleSvgClick = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (drawMode === 'none') return;
    const pt = pointFromMouse(e);
    if (!pt) return;

    if (drawMode === 'horizontal') {
      await onCreateDrawing({
        kind: 'horizontal',
        p1: pt,
        label: `${formatPrice(pt.price)}`,
      });
      onSetDrawMode('none');
      return;
    }

    if (!anchor) {
      setAnchor(pt);
      setCursorPoint(pt);
      return;
    }

    if (drawMode === 'measure') {
      setMeasureBox({ p1: anchor, p2: pt });
      setAnchor(null);
      setCursorPoint(null);
      onSetDrawMode('none');
      return;
    }

    await onCreateDrawing({
      kind: drawMode,
      p1: anchor,
      p2: pt,
    });
    setAnchor(null);
    setCursorPoint(null);
    onSetDrawMode('none');
  };

  const handleSelectTvRange = (range: TvRangeKey) => {
    const chart = chartRef.current;
    if (!chart || bars.length === 0) return;
    setActiveRange(range);
    const ts = chart.timeScale();
    if (range === 'All') {
      ts.fitContent();
      setLayoutTick((t) => t + 1);
      return;
    }

    const lastSec = Number(bars[bars.length - 1].time);
    let cutoffSec = lastSec;
    if (range === '1D') cutoffSec = lastSec - 86400;
    else if (range === '5D') cutoffSec = lastSec - 5 * 86400;
    else if (range === '1M') cutoffSec = lastSec - 30 * 86400;
    else if (range === '3M') cutoffSec = lastSec - 90 * 86400;
    else if (range === '6M') cutoffSec = lastSec - 180 * 86400;
    else if (range === '1Y') cutoffSec = lastSec - 365 * 86400;
    else if (range === 'YTD') {
      const jan1 = new Date(Date.UTC(new Date(lastSec * 1000).getUTCFullYear(), 0, 1));
      cutoffSec = Math.floor(jan1.getTime() / 1000);
    }

    const idx = bars.findIndex((b) => Number(b.time) >= cutoffSec);
    if (idx <= 0) {
      ts.fitContent();
    } else {
      ts.setVisibleLogicalRange({
        from: Math.max(0, idx - 2),
        to: bars.length + 5,
      });
    }
    setLayoutTick((t) => t + 1);
  };

  const handleChartContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, [data-no-chart-menu="true"]')) {
      return;
    }
    const el = containerRef.current;
    const series = mainSeriesRef.current;
    if (!el || !series || bars.length === 0) return;

    e.preventDefault();
    const rect = el.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;
    const price = series.coordinateToPrice(relY);
    if (price === null || !Number.isFinite(Number(price))) return;

    const menuW = 264;
    const menuH = 328;
    const clampedX = Math.max(12, Math.min(rect.width - menuW - 12, relX));
    const clampedY = Math.max(12, Math.min(rect.height - menuH - 12, relY));

    setContextMenu({
      x: clampedX,
      y: clampedY,
      price: Number(price),
    });
  };

  const activeLegend = useMemo(() => {
    if (hoverLegend) return hoverLegend;
    const last = bars[bars.length - 1];
    if (!last) return null;
    return {
      bar: last,
      sma: smaPoints[smaPoints.length - 1]?.value,
      ema: emaPoints[emaPoints.length - 1]?.value,
      bbUpper: bbPoints.upper[bbPoints.upper.length - 1]?.value,
      bbLower: bbPoints.lower[bbPoints.lower.length - 1]?.value,
      vwap: vwapPoints[vwapPoints.length - 1]?.value,
      rsi: rsiPoints[rsiPoints.length - 1]?.value,
      macd: macdPoints.macd[macdPoints.macd.length - 1]?.value,
    };
  }, [
    hoverLegend,
    bars,
    smaPoints,
    emaPoints,
    bbPoints,
    vwapPoints,
    rsiPoints,
    macdPoints,
  ]);

  const cryptoSuggestions = useMemo(
    () => allInstruments.filter((i) => i.assetClass === 'Crypto').slice(0, 3),
    [allInstruments]
  );

  // Force recomputation of SVG coordinates when layoutTick updates
  const renderedDrawings = useMemo(() => {
    void layoutTick;
    if (!showDrawings) return [];
    return drawings.map((d) => ({
      drawing: d,
      c1: toCoords(d.p1),
      c2: d.p2 ? toCoords(d.p2) : null,
      yOnly: mainSeriesRef.current?.priceToCoordinate(d.p1.price) ?? null,
    }));
  }, [drawings, showDrawings, layoutTick, canvasSize, bars]);

  const previewCoords = useMemo(() => {
    void layoutTick;
    if (!anchor || !cursorPoint) return null;
    return {
      c1: toCoords(anchor),
      c2: toCoords(cursorPoint),
      p1: anchor,
      p2: cursorPoint,
    };
  }, [anchor, cursorPoint, layoutTick]);

  const measureCoords = useMemo(() => {
    void layoutTick;
    if (!measureBox) return null;
    return {
      c1: toCoords(measureBox.p1),
      c2: toCoords(measureBox.p2),
      p1: measureBox.p1,
      p2: measureBox.p2,
    };
  }, [measureBox, layoutTick]);

  const activeMeasureDisplay =
    drawMode === 'measure' && previewCoords?.c1 && previewCoords?.c2
      ? previewCoords
      : measureCoords;

  const formatDurationLabel = (secDiff: number) => {
    const abs = Math.abs(Math.round(secDiff));
    if (abs < 3600) return `${Math.max(1, Math.round(abs / 60))}m`;
    if (abs < 86400) {
      const h = Math.floor(abs / 3600);
      const m = Math.round((abs % 3600) / 60);
      return m > 0 ? `${h}h ${m}m` : `${h}h`;
    }
    const d = Math.floor(abs / 86400);
    const h = Math.round((abs % 86400) / 3600);
    return h > 0 ? `${d}d ${h}h` : `${d}d`;
  };

  const quickQtyNum = Math.max(0.0001, Number(quickQty) || 0.02);
  const markRef = liveMark ?? activeLegend?.bar.close ?? 0;

  return (
    <div
      ref={containerRef}
      onContextMenu={handleChartContextMenu}
      className="relative h-full w-full overflow-hidden bg-[#06090F] select-none"
    >
      {/* Full-Viewport Chart Host */}
      <div ref={chartHostRef} className="h-full w-full" />

      {/* Top-Left Non-Obstructive Translucent OHLCV + DOM Quick Buy/Sell + Collapsible Indicators */}
      <div
        className={`pointer-events-none absolute left-3 lg:left-16 z-10 flex max-w-[calc(100%-84px)] lg:max-w-[calc(100%-140px)] flex-col gap-1.5 transition-all duration-150 ${
          isFullscreen ? 'top-[58px]' : 'top-[106px]'
        }`}
      >
        <div className="glass-panel flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-1">
          <span className="font-mono text-xs font-semibold text-white">
            {symbol}
          </span>
          {activeLegend && (
            <div className="flex flex-wrap items-center gap-x-2.5 font-mono text-[11px] tabular-nums">
              <span className="text-slate-400">
                O <span className="text-slate-100">{formatPrice(activeLegend.bar.open)}</span>
              </span>
              <span className="text-slate-400">
                H <span className="text-emerald-400">{formatPrice(activeLegend.bar.high)}</span>
              </span>
              <span className="text-slate-400">
                L <span className="text-red-400">{formatPrice(activeLegend.bar.low)}</span>
              </span>
              <span className="text-slate-400">
                C{' '}
                <span
                  className={
                    activeLegend.bar.close >= activeLegend.bar.open
                      ? 'text-emerald-400'
                      : 'text-red-400'
                  }
                >
                  {formatPrice(activeLegend.bar.close)}
                </span>
              </span>
              <span className="hidden text-slate-400 sm:inline">
                V{' '}
                <span className="text-slate-200">
                  {activeLegend.bar.volume.toLocaleString('en-US', {
                    maximumFractionDigits: 2,
                  })}
                </span>
              </span>
            </div>
          )}
        </div>

        {/* One-Click TradingView DOM Sell / Qty / Buy Strip (Desktop) */}
        <div className="pointer-events-auto hidden sm:flex items-center gap-1.5 w-fit">
          <button
            type="button"
            onClick={() =>
              onPrefillOrder?.({
                side: 'sell',
                type: 'market',
                qty: quickQtyNum,
                openTicket: true,
              })
            }
            title={`Stage SELL ${quickQtyNum} ${symbol} @ Market`}
            className="glass-panel flex flex-col items-start rounded-lg border-red-500/40 bg-red-500/[0.12] px-2.5 py-1 text-left transition-colors hover:border-red-400/70 hover:bg-red-500/[0.22]"
          >
            <span className="font-mono text-[11px] font-semibold text-red-200 tabular-nums leading-tight">
              {liveMark !== null ? formatPrice(liveMark) : '—'}
            </span>
            <span className="font-mono text-[9px] uppercase tracking-wider text-red-400 leading-tight">
              Sell
            </span>
          </button>

          <input
            type="number"
            step="any"
            min="0"
            aria-label="Quick order quantity"
            value={quickQty}
            onChange={(e) => setQuickQty(e.target.value)}
            className="glass-input h-[30px] w-14 rounded-lg px-1.5 text-center font-mono text-[11px] text-white outline-none focus:border-[#D4AF37] tabular-nums"
          />

          <button
            type="button"
            onClick={() =>
              onPrefillOrder?.({
                side: 'buy',
                type: 'market',
                qty: quickQtyNum,
                openTicket: true,
              })
            }
            title={`Stage BUY ${quickQtyNum} ${symbol} @ Market`}
            className="glass-panel flex flex-col items-end rounded-lg border-emerald-500/40 bg-emerald-500/[0.12] px-2.5 py-1 text-right transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/[0.22]"
          >
            <span className="font-mono text-[11px] font-semibold text-emerald-200 tabular-nums leading-tight">
              {liveMark !== null ? formatPrice(liveMark) : '—'}
            </span>
            <span className="font-mono text-[9px] uppercase tracking-wider text-emerald-400 leading-tight">
              Buy
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIndicatorsCollapsed((v) => !v)}
            title={indicatorsCollapsed ? 'Expand indicator readouts' : 'Collapse indicator readouts'}
            className="glass-panel-subtle flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:border-white/25 hover:text-white"
          >
            {indicatorsCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {!indicatorsCollapsed && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-1 font-mono text-[10px] tabular-nums">
            {workspace.indicators.sma20 && activeLegend?.sma !== undefined && (
              <span className="text-[#5B8DEF]">
                SMA20 {formatPrice(activeLegend.sma)}
              </span>
            )}
            {workspace.indicators.ema20 && activeLegend?.ema !== undefined && (
              <span className="text-[#D4AF37]">
                EMA20 {formatPrice(activeLegend.ema)}
              </span>
            )}
            {workspace.indicators.bb &&
              activeLegend?.bbUpper !== undefined &&
              activeLegend?.bbLower !== undefined && (
                <span className="text-slate-400">
                  BB {formatPrice(activeLegend.bbUpper)} / {formatPrice(activeLegend.bbLower)}
                </span>
              )}
            {workspace.indicators.vwap && activeLegend?.vwap !== undefined && (
              <span className="text-purple-300">
                VWAP {formatPrice(activeLegend.vwap)}
              </span>
            )}
            {workspace.indicators.subPane === 'rsi' && activeLegend?.rsi !== undefined && (
              <span className="text-[#5B8DEF]">RSI(14) {activeLegend.rsi.toFixed(1)}</span>
            )}
            {workspace.indicators.subPane === 'macd' && activeLegend?.macd !== undefined && (
              <span className="text-[#5B8DEF]">MACD {activeLegend.macd.toFixed(2)}</span>
            )}
            {compareSymbol && (
              <span className="text-amber-300">vs {compareSymbol} (%)</span>
            )}
            <span className="hidden text-slate-500 md:inline">
              {instrument?.sessionNote ?? sessionNote}
            </span>
          </div>
        )}
      </div>

      {/* Interactive Drawing Mode Banner */}
      {drawMode !== 'none' && (
        <div
          className={`glass-panel-popover fixed left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-[11px] text-amber-100 ${
            isFullscreen ? 'top-[58px]' : 'top-[106px]'
          }`}
        >
          <span>
            {drawMode === 'horizontal'
              ? 'Click chart to place horizontal level'
              : drawMode === 'measure'
                ? anchor
                  ? 'Click second point to finish measurement'
                  : 'Click starting point to measure price & bars'
                : anchor
                  ? 'Click second point to finish drawing'
                  : `Click starting point for ${drawMode}`}
          </span>
          <button
            type="button"
            onClick={() => {
              setAnchor(null);
              onSetDrawMode('none');
            }}
            className="rounded-full p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
            title="Cancel drawing (Esc)"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Interactive Magnify Box-Zoom Banner */}
      {magnifyMode && drawMode === 'none' && (
        <div
          className={`glass-panel-popover fixed left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-[11px] text-amber-100 ${
            isFullscreen ? 'top-[58px]' : 'top-[106px]'
          }`}
        >
          <span>Drag a box on the chart to magnify</span>
          <button
            type="button"
            onClick={() => {
              setMagnifyRect(null);
              onSetMagnifyMode(false);
            }}
            className="rounded-full p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
            title="Cancel magnify (Esc)"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* SVG Drawing, Measure Ruler & Magnify Box Overlay */}
      <svg
        width={canvasSize.width}
        height={canvasSize.height}
        onClick={handleSvgClick}
        onMouseDown={(e) => {
          if (drawMode === 'none' && magnifyMode && e.button === 0) {
            const el = containerRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            setMagnifyRect({ startX: x, startY: y, currX: x, currY: y });
          }
        }}
        onMouseMove={(e) => {
          if (drawMode !== 'none' && anchor) {
            const pt = pointFromMouse(e);
            if (pt) setCursorPoint(pt);
          } else if (drawMode === 'none' && magnifyMode && magnifyRect) {
            const el = containerRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            setMagnifyRect((prev) =>
              prev
                ? {
                    ...prev,
                    currX: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
                    currY: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
                  }
                : null
            );
          }
        }}
        onMouseUp={() => {
          if (drawMode === 'none' && magnifyMode && magnifyRect) {
            const minX = Math.min(magnifyRect.startX, magnifyRect.currX);
            const maxX = Math.max(magnifyRect.startX, magnifyRect.currX);
            const minY = Math.min(magnifyRect.startY, magnifyRect.currY);
            const maxY = Math.max(magnifyRect.startY, magnifyRect.currY);
            const chart = chartRef.current;
            const series = mainSeriesRef.current;

            if (chart && series && maxX - minX >= 12 && maxY - minY >= 12) {
              const timeScale = chart.timeScale();
              const priceScale = chart.priceScale('right');
              const l1 = timeScale.coordinateToLogical(minX);
              const l2 = timeScale.coordinateToLogical(maxX);
              const visibleLogical = timeScale.getVisibleLogicalRange();
              const plotW = Math.max(120, canvasSize.width - priceScale.width());

              const fromL =
                l1 !== null && Number.isFinite(Number(l1))
                  ? Number(l1)
                  : visibleLogical
                    ? visibleLogical.from + (minX / plotW) * (visibleLogical.to - visibleLogical.from)
                    : null;
              const toL =
                l2 !== null && Number.isFinite(Number(l2))
                  ? Number(l2)
                  : visibleLogical
                    ? visibleLogical.from + (maxX / plotW) * (visibleLogical.to - visibleLogical.from)
                    : null;

              if (fromL !== null && toL !== null && Math.abs(toL - fromL) >= 2) {
                timeScale.setVisibleLogicalRange({
                  from: Math.min(fromL, toL),
                  to: Math.max(fromL, toL),
                });
              }

              const pTop = series.coordinateToPrice(minY);
              const pBot = series.coordinateToPrice(maxY);
              if (
                pTop !== null &&
                pBot !== null &&
                Number.isFinite(Number(pTop)) &&
                Number.isFinite(Number(pBot)) &&
                Math.abs(Number(pTop) - Number(pBot)) > 0
              ) {
                priceScale.setVisibleRange({
                  from: Math.min(Number(pTop), Number(pBot)),
                  to: Math.max(Number(pTop), Number(pBot)),
                });
              }
              setLayoutTick((t) => t + 1);
            }

            setMagnifyRect(null);
            onSetMagnifyMode(false);
          }
        }}
        className={`absolute inset-0 z-10 ${
          drawMode !== 'none'
            ? 'pointer-events-auto cursor-crosshair'
            : magnifyMode
              ? 'pointer-events-auto cursor-zoom-in'
              : 'pointer-events-none'
        }`}
      >
        {renderedDrawings.map(({ drawing, c1, c2, yOnly }) => {
          if (drawing.kind === 'horizontal' && yOnly !== null) {
            const y = Number(yOnly);
            return (
              <g key={drawing.id}>
                <line
                  x1={0}
                  y1={y}
                  x2={Math.max(0, canvasSize.width - 70)}
                  y2={y}
                  stroke={drawing.color ?? '#D4AF37'}
                  strokeWidth={1.25}
                  strokeDasharray="5 3"
                />
                <text
                  x={12}
                  y={y - 5}
                  fill="#FDE68A"
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                >
                  H {formatPrice(drawing.p1.price)}
                </text>
              </g>
            );
          }

          if (drawing.kind === 'trendline' && c1 && c2) {
            return (
              <g key={drawing.id}>
                <line
                  x1={c1.x}
                  y1={c1.y}
                  x2={c2.x}
                  y2={c2.y}
                  stroke={drawing.color ?? '#5B8DEF'}
                  strokeWidth={1.75}
                />
                <circle cx={c1.x} cy={c1.y} r={3} fill="#5B8DEF" />
                <circle cx={c2.x} cy={c2.y} r={3} fill="#5B8DEF" />
              </g>
            );
          }

          if (drawing.kind === 'rectangle' && c1 && c2) {
            const rx = Math.min(c1.x, c2.x);
            const ry = Math.min(c1.y, c2.y);
            const rw = Math.max(4, Math.abs(c2.x - c1.x));
            const rh = Math.max(4, Math.abs(c2.y - c1.y));
            return (
              <rect
                key={drawing.id}
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                fill="rgba(212, 175, 55, 0.1)"
                stroke="#D4AF37"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            );
          }

          if (drawing.kind === 'fibonacci' && c1 && c2) {
            const leftX = Math.min(c1.x, c2.x);
            const rightX = Math.max(c1.x, c2.x, leftX + 90);
            const highP = Math.max(drawing.p1.price, drawing.p2?.price ?? drawing.p1.price);
            const lowP = Math.min(drawing.p1.price, drawing.p2?.price ?? drawing.p1.price);
            const series = mainSeriesRef.current;
            if (!series) return null;

            return (
              <g key={drawing.id}>
                <line
                  x1={c1.x}
                  y1={c1.y}
                  x2={c2.x}
                  y2={c2.y}
                  stroke="rgba(212, 175, 55, 0.45)"
                  strokeDasharray="2 3"
                />
                {FIB_LEVELS.map((lvl) => {
                  const p = highP - (highP - lowP) * lvl;
                  const yCoord = series.priceToCoordinate(p);
                  if (yCoord === null) return null;
                  const y = Number(yCoord);
                  const isGolden = lvl === 0.618 || lvl === 0.5;
                  return (
                    <g key={lvl}>
                      <line
                        x1={leftX}
                        y1={y}
                        x2={rightX}
                        y2={y}
                        stroke={isGolden ? '#D4AF37' : 'rgba(148, 163, 184, 0.45)'}
                        strokeWidth={isGolden ? 1.2 : 0.9}
                      />
                      <text
                        x={leftX + 4}
                        y={y - 3}
                        fill={isGolden ? '#FDE68A' : '#94A3B8'}
                        fontSize="9"
                        fontFamily="ui-monospace, monospace"
                      >
                        {(lvl * 100).toFixed(1)}% ({formatPrice(p)})
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          }

          return null;
        })}

        {/* Active / Completed Price & Bar Measurement Overlay */}
        {activeMeasureDisplay?.c1 && activeMeasureDisplay?.c2 && (() => {
          const { c1, c2, p1, p2 } = activeMeasureDisplay;
          const rx = Math.min(c1.x, c2.x);
          const ry = Math.min(c1.y, c2.y);
          const rw = Math.max(2, Math.abs(c2.x - c1.x));
          const rh = Math.max(2, Math.abs(c2.y - c1.y));
          const diff = p2.price - p1.price;
          const pct = p1.price !== 0 ? (diff / p1.price) * 100 : 0;
          const isUp = diff >= 0;
          const barDelta = Math.abs(p2.index - p1.index);
          const durLabel = formatDurationLabel(p2.timestamp - p1.timestamp);
          const strokeCol = isUp ? '#10B981' : '#EF4444';
          const fillCol = isUp ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';
          const boxCenterX = Math.max(88, Math.min(canvasSize.width - 96, rx + rw / 2));
          const boxLabelY = ry > 36 ? ry - 10 : ry + rh + 24;

          return (
            <g>
              <rect
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                fill={fillCol}
                stroke={strokeCol}
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
              <line
                x1={c1.x}
                y1={c1.y}
                x2={c2.x}
                y2={c2.y}
                stroke={strokeCol}
                strokeWidth={1.3}
              />
              <rect
                x={boxCenterX - 84}
                y={boxLabelY - 15}
                width={168}
                height={24}
                rx={6}
                fill="rgba(8, 12, 20, 0.86)"
                stroke={strokeCol}
                strokeWidth={0.9}
              />
              <text
                x={boxCenterX}
                y={boxLabelY}
                textAnchor="middle"
                fill="#F8FAFC"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {`${diff >= 0 ? '+' : ''}${formatPrice(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barDelta}b ${durLabel}`}
              </text>
            </g>
          );
        })()}

        {/* Live 2-point preview during active drawing */}
        {drawMode !== 'measure' && previewCoords?.c1 && previewCoords?.c2 && (
          <g opacity={0.8}>
            {drawMode === 'rectangle' ? (
              <rect
                x={Math.min(previewCoords.c1.x, previewCoords.c2.x)}
                y={Math.min(previewCoords.c1.y, previewCoords.c2.y)}
                width={Math.abs(previewCoords.c2.x - previewCoords.c1.x)}
                height={Math.abs(previewCoords.c2.y - previewCoords.c1.y)}
                fill="rgba(212, 175, 55, 0.14)"
                stroke="#D4AF37"
                strokeDasharray="4 2"
              />
            ) : (
              <line
                x1={previewCoords.c1.x}
                y1={previewCoords.c1.y}
                x2={previewCoords.c2.x}
                y2={previewCoords.c2.y}
                stroke="#D4AF37"
                strokeWidth={1.5}
                strokeDasharray="4 2"
              />
            )}
          </g>
        )}

        {/* Live Magnify Box Selection */}
        {magnifyRect && (
          <rect
            x={Math.min(magnifyRect.startX, magnifyRect.currX)}
            y={Math.min(magnifyRect.startY, magnifyRect.currY)}
            width={Math.max(2, Math.abs(magnifyRect.currX - magnifyRect.startX))}
            height={Math.max(2, Math.abs(magnifyRect.currY - magnifyRect.startY))}
            fill="rgba(212, 175, 55, 0.14)"
            stroke="#D4AF37"
            strokeWidth={1.25}
            strokeDasharray="4 2"
          />
        )}
      </svg>

      {/* Dismiss active measurement chip if completed */}
      {measureBox && drawMode !== 'measure' && (
        <div className="pointer-events-auto fixed bottom-12 left-1/2 z-15 -translate-x-1/2">
          <button
            type="button"
            onClick={() => setMeasureBox(null)}
            className="glass-panel-popover flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] text-slate-200 hover:text-white"
          >
            <span>Clear measurement</span>
            <X className="h-3 w-3 text-slate-400" />
          </button>
        </div>
      )}

      {/* Right-Click TradingView Chart Context Menu (Smoked Glass) */}
      {contextMenu && (
        <div
          data-no-chart-menu="true"
          onMouseDown={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="glass-panel-popover pointer-events-auto fixed z-50 w-64 rounded-xl py-1.5 text-xs shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              const txt = formatPrice(contextMenu.price);
              void navigator.clipboard?.writeText(txt).catch(() => undefined);
              onNotify?.(`Copied price $${txt}`);
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            <span className="flex items-center gap-2">
              <Copy className="h-3.5 w-3.5 text-slate-400" />
              <span className="font-mono">Copy price ${formatPrice(contextMenu.price)}</span>
            </span>
          </button>

          <div className="my-1 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={() => {
              const cond = contextMenu.price >= markRef ? 'above' : 'below';
              void onCreateQuickAlert?.(cond, contextMenu.price).then(() => {
                onNotify?.(
                  `Alert armed: ${symbol} ${cond} $${formatPrice(contextMenu.price)}`
                );
              });
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            <span className="flex items-center gap-2 truncate">
              <BellPlus className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
              <span className="truncate">
                Add alert @ ${formatPrice(contextMenu.price)}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const isAbove = contextMenu.price >= markRef;
              onPrefillOrder?.({
                side: 'sell',
                type: isAbove ? 'limit' : 'stop',
                limitPrice: isAbove ? contextMenu.price : undefined,
                stopPrice: !isAbove ? contextMenu.price : undefined,
                qty: quickQtyNum,
                openTicket: true,
              });
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-red-300"
          >
            <span className="flex items-center gap-2 truncate">
              <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-red-400" />
              <span className="truncate font-mono">
                Sell {symbol} @ ${formatPrice(contextMenu.price)}{' '}
                {contextMenu.price >= markRef ? 'limit' : 'stop'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const isBelow = contextMenu.price <= markRef;
              onPrefillOrder?.({
                side: 'buy',
                type: isBelow ? 'limit' : 'stop',
                limitPrice: isBelow ? contextMenu.price : undefined,
                stopPrice: !isBelow ? contextMenu.price : undefined,
                qty: quickQtyNum,
                openTicket: true,
              });
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-emerald-300"
          >
            <span className="flex items-center gap-2 truncate">
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate font-mono">
                Buy {symbol} @ ${formatPrice(contextMenu.price)}{' '}
                {contextMenu.price <= markRef ? 'limit' : 'stop'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onPrefillOrder?.({
                side: contextMenu.price <= markRef ? 'buy' : 'sell',
                type: 'limit',
                limitPrice: contextMenu.price,
                qty: quickQtyNum,
                openTicket: true,
              });
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            <span className="flex items-center gap-2 truncate">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">
                Add order @ ${formatPrice(contextMenu.price)}...
              </span>
            </span>
          </button>

          <div className="my-1 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={() => {
              onToggleCrosshairLock?.();
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            <span>{crosshairLocked ? 'Unlock magnet crosshair' : 'Lock magnet crosshair'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleShowDrawings?.();
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            {showDrawings ? (
              <EyeOff className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{showDrawings ? 'Hide drawings' : 'Show drawings'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onZoomReset?.();
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
            <span>Reset chart scale</span>
          </button>

          {drawings.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearDrawings?.();
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-300 hover:bg-red-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Remove {drawings.length} drawing(s)</span>
            </button>
          )}

          <div className="my-1 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={() => {
              onOpenChartSettings?.();
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            <Settings2 className="h-3.5 w-3.5 text-slate-400" />
            <span>Settings...</span>
          </button>
        </div>
      )}

      {/* Compact Active Drawings Chip Strip */}
      {drawings.length > 0 && showDrawings && (
        <div className="pointer-events-none fixed bottom-12 left-3 lg:left-16 z-15 flex flex-wrap gap-1">
          {drawings.slice(-5).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => void onDeleteDrawing(d.id)}
              title={`Delete ${d.kind} drawing`}
              className="glass-panel pointer-events-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] text-slate-200 hover:border-red-400/50 hover:text-red-300"
            >
              <span>
                {d.kind === 'horizontal'
                  ? `H ${formatPrice(d.p1.price)}`
                  : d.kind === 'trendline'
                    ? 'Trend'
                    : d.kind === 'fibonacci'
                      ? 'Fib'
                      : 'Zone'}
              </span>
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          ))}
        </div>
      )}

      {/* Honest Empty / Unavailable Market Feed State */}
      {bars.length === 0 && (
        <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center p-6">
          <div className="glass-panel-popover pointer-events-auto max-w-md space-y-3 rounded-xl p-5 text-center">
            <div className="flex items-center justify-center gap-2">
              <span className="font-mono text-sm font-semibold text-white">
                {symbol}
              </span>
              <FeedStatusBadge status={feedStatus} compact />
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {chartLoading
                ? 'Loading historical OHLCV bars from market adapter...'
                : feedError ||
                  `Live candle feed is currently ${feedStatus.toLowerCase()} for ${symbol}. Keepline never displays fabricated candles or prices.`}
            </p>
            <div className="font-mono text-[11px] text-slate-500">
              {providerName} · {formatDataTimestamp(dataTimestamp)}
            </div>
            {!chartLoading && cryptoSuggestions.length > 0 && (
              <div className="pt-1">
                <div className="mb-2 text-[11px] text-slate-400">
                  Switch to a live 24/7 market feed:
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {cryptoSuggestions.map((item) => (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => onSelectSymbol(item.symbol)}
                      className="rounded border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2.5 py-1 font-mono text-xs text-amber-200 hover:bg-[#D4AF37]/20"
                    >
                      {item.symbol}{' '}
                      {item.changePct !== null ? `(${formatPct(item.changePct)})` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom-right Subtle Live Price Watermark */}
      {liveMark !== null && bars.length > 0 && (
        <div className="pointer-events-none absolute bottom-12 right-20 z-10 hidden font-mono text-[10px] text-slate-500 lg:block">
          Mark ${formatPrice(liveMark)} · {providerName}
        </div>
      )}

      {/* TradingView Bottom Date-Range, Clock & Scale Strip (Desktop) */}
      <div className="pointer-events-none fixed bottom-2 left-3 right-[62px] z-15 hidden lg:flex">
        <div className="glass-panel pointer-events-auto flex h-8 w-full items-center justify-between rounded-xl px-2.5">
          <div className="flex items-center gap-0.5">
            {TV_RANGES.map((range) => (
              <button
                key={range}
                type="button"
                onClick={() => handleSelectTvRange(range)}
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition-colors whitespace-nowrap ${
                  activeRange === range
                    ? 'bg-[#D4AF37]/18 text-[#D4AF37]'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {range}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            <span className="text-slate-400">{clockLabel}</span>
            <div className="h-3.5 w-px bg-white/[0.1]" />
            <button
              type="button"
              onClick={onToggleLogScale}
              title="Toggle logarithmic price scale"
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                workspace.chartSettings.logScale
                  ? 'bg-[#D4AF37]/20 text-[#D4AF37]'
                  : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              LOG
            </button>
            <button
              type="button"
              onClick={onToggleAutoScale}
              title="Toggle auto price scale"
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                workspace.chartSettings.autoScale
                  ? 'bg-[#D4AF37]/20 text-[#D4AF37]'
                  : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              AUTO
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
