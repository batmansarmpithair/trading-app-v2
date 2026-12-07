import React from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  Minus,
  Percent,
  Ruler,
  ScanSearch,
  Square,
  Trash2,
  TrendingUp,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DrawingToolKind } from './deskTypes';

interface LeftDrawingToolbarProps {
  drawMode: DrawingToolKind;
  onSelectDrawMode: (mode: DrawingToolKind) => void;
  magnifyMode: boolean;
  onToggleMagnifyMode: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  showDrawings: boolean;
  onToggleShowDrawings: () => void;
  crosshairLocked: boolean;
  onToggleCrosshairLock: () => void;
  drawingCount: number;
  onClearDrawings: () => void;
  isFullscreen?: boolean;
}

export const LeftDrawingToolbar: React.FC<LeftDrawingToolbarProps> = ({
  drawMode,
  onSelectDrawMode,
  magnifyMode,
  onToggleMagnifyMode,
  onZoomIn,
  onZoomOut,
  showDrawings,
  onToggleShowDrawings,
  crosshairLocked,
  onToggleCrosshairLock,
  drawingCount,
  onClearDrawings,
  isFullscreen = false,
}) => {
  const tools: {
    id: DrawingToolKind;
    label: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'none', label: 'Crosshair / Pan', icon: Crosshair },
    { id: 'trendline', label: 'Trendline', icon: TrendingUp },
    { id: 'horizontal', label: 'Horizontal Level', icon: Minus },
    { id: 'fibonacci', label: 'Fib Retracement', icon: Percent },
    { id: 'rectangle', label: 'Supply / Demand Zone', icon: Square },
    { id: 'measure', label: 'Price & Bar Measure', icon: Ruler },
  ];

  return (
    <aside
      aria-label="Chart drawing tools"
      className={`glass-panel pointer-events-auto fixed left-3 z-20 hidden w-10 flex-col items-center gap-1 rounded-xl py-1.5 lg:flex transition-all duration-150 ${
        isFullscreen ? 'top-[58px]' : 'top-[106px]'
      }`}
    >
      {tools.map((tool) => {
        const Icon = tool.icon;
        const active =
          tool.id === 'none'
            ? drawMode === 'none' && !magnifyMode
            : drawMode === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            title={tool.label}
            aria-label={tool.label}
            onClick={() => onSelectDrawMode(tool.id)}
            className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
              active
                ? 'border-[#D4AF37]/50 bg-[#D4AF37]/18 text-[#D4AF37]'
                : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}

      <div className="my-0.5 h-px w-5 bg-white/[0.1]" />

      <button
        type="button"
        title="Magnify area (drag box)"
        aria-label="Magnify area"
        onClick={onToggleMagnifyMode}
        className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
          magnifyMode
            ? 'border-[#D4AF37]/50 bg-[#D4AF37]/18 text-[#D4AF37]'
            : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
        }`}
      >
        <ScanSearch className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        title="Zoom in (+)"
        aria-label="Zoom in"
        onClick={onZoomIn}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        <ZoomIn className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        title="Zoom out (-)"
        aria-label="Zoom out"
        onClick={onZoomOut}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        <ZoomOut className="h-3.5 w-3.5" />
      </button>

      <div className="my-0.5 h-px w-5 bg-white/[0.1]" />

      <button
        type="button"
        title={crosshairLocked ? 'Unlock magnet crosshair' : 'Magnet crosshair mode'}
        aria-label="Toggle magnet crosshair"
        onClick={onToggleCrosshairLock}
        className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
          crosshairLocked
            ? 'border-[#D4AF37]/50 bg-[#D4AF37]/18 text-[#D4AF37]'
            : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
        }`}
      >
        {crosshairLocked ? (
          <Lock className="h-3.5 w-3.5" />
        ) : (
          <Unlock className="h-3.5 w-3.5" />
        )}
      </button>

      <button
        type="button"
        title={showDrawings ? 'Hide chart drawings' : 'Show chart drawings'}
        aria-label="Toggle drawings visibility"
        onClick={onToggleShowDrawings}
        className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
          !showDrawings
            ? 'border-amber-400/45 bg-amber-400/15 text-amber-300'
            : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
        }`}
      >
        {showDrawings ? (
          <Eye className="h-3.5 w-3.5" />
        ) : (
          <EyeOff className="h-3.5 w-3.5" />
        )}
      </button>

      {drawingCount > 0 && (
        <button
          type="button"
          title={`Clear all ${drawingCount} drawing(s)`}
          aria-label="Clear drawings"
          onClick={onClearDrawings}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </aside>
  );
};
