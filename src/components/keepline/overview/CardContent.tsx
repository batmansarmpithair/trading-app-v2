import React from 'react';
import { WifiOff } from 'lucide-react';
import type { CandlePoint } from '../../../server/types';

interface CardShellProps {
  eyebrow: string;
  accent?: 'blue' | 'violet' | 'amber';
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

const ACCENT_LINE: Record<'blue' | 'violet' | 'amber', string> = {
  blue: 'bg-[#D9D9D9]/80',
  violet: 'bg-[#A5A5A5]/80',
  amber: 'bg-[#F5F5F5]/90',
};

const ACCENT_TEXT: Record<'blue' | 'violet' | 'amber', string> = {
  blue: 'text-[#D9D9D9]',
  violet: 'text-[#A5A5A5]',
  amber: 'text-[#F5F5F5]',
};

export const CardContent: React.FC<CardShellProps> = ({
  eyebrow,
  accent = 'blue',
  rightSlot,
  children,
}) => {
  return (
    <div className="relative flex h-full w-full flex-col justify-between p-6 text-[#F5F5F5] sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <div
          className={`flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.2em] ${ACCENT_TEXT[accent]}`}
        >
          <span
            className={`h-[1px] w-5 ${ACCENT_LINE[accent]}`}
            aria-hidden="true"
          />
          <span>{eyebrow}</span>
        </div>
        {rightSlot}
      </div>

      <div className="mt-4 flex flex-1 flex-col justify-between">{children}</div>
    </div>
  );
};

interface MiniCandleChartProps {
  candles: CandlePoint[];
  loading?: boolean;
  unavailableReason?: string | null;
  height?: number;
}

export const MiniCandleChart: React.FC<MiniCandleChartProps> = ({
  candles,
  loading = false,
  unavailableReason,
  height = 132,
}) => {
  if (loading && candles.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex w-full items-center justify-center rounded-xl border border-white/[0.12] bg-[#080808] font-mono text-[11px] text-[#A5A5A5]"
      >
        Loading verified 15M bars...
      </div>
    );
  }

  if (candles.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#080808] px-4 text-center"
      >
        <WifiOff className="h-4 w-4 text-[#D9D9D9]" />
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F5F5F5]">
          OHLC Bars Unavailable
        </span>
        <span className="line-clamp-2 text-[11px] text-[#A5A5A5]">
          {unavailableReason || 'Provider bars currently offline.'}
        </span>
      </div>
    );
  }

  const slice = candles.slice(-28);
  const w = 340;
  const h = height;
  const padX = 8;
  const padY = 10;

  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const c of slice) {
    if (c.low < minLow) minLow = c.low;
    if (c.high > maxHigh) maxHigh = c.high;
  }
  const span = Math.max(maxHigh - minLow, 1e-6);
  const mapY = (val: number) =>
    h - padY - ((val - minLow) / span) * (h - padY * 2);

  const stepX = slice.length > 1 ? (w - padX * 2) / (slice.length - 1) : 0;
  const candleW = Math.max(4, Math.min(8, stepX * 0.62));

  const closePath = slice
    .map((c, idx) => {
      const x = padX + idx * stepX;
      const y = mapY(c.close);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#080808]">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="block h-full w-full"
        aria-label="Verified 15-minute OHLC price chart"
      >
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            y1={padY + (h - padY * 2) * ratio}
            x2={w - padX}
            y2={padY + (h - padY * 2) * ratio}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />
        ))}

        {slice.map((c, idx) => {
          const x = padX + idx * stepX;
          const yHigh = mapY(c.high);
          const yLow = mapY(c.low);
          const yOpen = mapY(c.open);
          const yClose = mapY(c.close);
          const bullish = c.close >= c.open;
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(Math.abs(yClose - yOpen), 2);
          const color = bullish ? '#D9D9D9' : '#666666';

          return (
            <g key={c.timestamp || idx}>
              <line
                x1={x}
                y1={yHigh}
                x2={x}
                y2={yLow}
                stroke={color}
                strokeWidth="1.2"
                strokeOpacity="0.8"
              />
              <rect
                x={x - candleW * 0.5}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                rx="1"
                fill={color}
                fillOpacity="0.92"
              />
            </g>
          );
        })}

        <path
          d={closePath}
          fill="none"
          stroke="#F5F5F5"
          strokeWidth="1.35"
          strokeOpacity="0.9"
        />
      </svg>
    </div>
  );
};

interface MiniEquityCurveChartProps {
  points: { label: string; equity: number }[];
  height?: number;
}

export const MiniEquityCurveChart: React.FC<MiniEquityCurveChartProps> = ({
  points,
  height = 148,
}) => {
  const w = 520;
  const h = height;
  const padX = 10;
  const padY = 14;

  const vals = points.map((p) => p.equity);
  const startVal = vals[0] ?? 10000;
  const minVal = Math.min(...vals, startVal);
  const maxVal = Math.max(...vals, startVal);
  const span = Math.max(maxVal - minVal, 50);

  const mapY = (v: number) =>
    h - padY - ((v - minVal) / span) * (h - padY * 2);
  const stepX = points.length > 1 ? (w - padX * 2) / (points.length - 1) : 0;

  const pathD = points
    .map((pt, idx) => {
      const x = padX + idx * stepX;
      const y = mapY(pt.equity);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const lastX = padX + (points.length - 1) * stepX;
  const areaD = `${pathD} L${lastX.toFixed(1)},${(h - padY).toFixed(1)} L${padX},${(
    h - padY
  ).toFixed(1)} Z`;

  const baselineY = mapY(startVal);
  const isUp = (vals[vals.length - 1] ?? startVal) >= startVal;

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#080808]">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="block h-full w-full"
        aria-label="Account equity curve"
      >
        <defs>
          <linearGradient id="keeplineEqFill" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={isUp ? '#D9D9D9' : '#A5A5A5'}
              stopOpacity="0.24"
            />
            <stop
              offset="100%"
              stopColor={isUp ? '#D9D9D9' : '#A5A5A5'}
              stopOpacity="0.0"
            />
          </linearGradient>
        </defs>

        <line
          x1={padX}
          y1={baselineY}
          x2={w - padX}
          y2={baselineY}
          stroke="rgba(217,217,217,0.32)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        <path d={areaD} fill="url(#keeplineEqFill)" />
        <path
          d={pathD}
          fill="none"
          stroke={isUp ? '#F5F5F5' : '#A5A5A5'}
          strokeWidth="2.2"
        />

        {points.length > 0 && (
          <circle
            cx={lastX}
            cy={mapY(vals[vals.length - 1] ?? startVal)}
            r="4"
            fill={isUp ? '#F5F5F5' : '#A5A5A5'}
          />
        )}
      </svg>
    </div>
  );
};
