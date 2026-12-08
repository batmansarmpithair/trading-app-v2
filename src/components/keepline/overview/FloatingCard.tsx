import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CARD_SPECS, type OverviewCardId } from './overviewTypes';
import { useThreeDCardRegistry } from './ThreeDScene';

interface FloatingCardProps {
  id: OverviewCardId;
  className?: string;
  children: React.ReactNode;
}

export const FloatingCard: React.FC<FloatingCardProps> = ({
  id,
  className = '',
  children,
}) => {
  const {
    attachCardSlot,
    setHoveredCard,
    focusCard,
    activeCardId,
    isFallbackMode,
  } = useThreeDCardRegistry();
  const spec = CARD_SPECS[id];
  const [slotEl, setSlotEl] = useState<HTMLDivElement | null>(null);
  const faceRef = useRef<HTMLDivElement | null>(null);
  const [fallbackHovered, setFallbackHovered] = useState(false);

  useEffect(() => {
    if (isFallbackMode) return;

    const el = document.createElement('div');
    el.dataset.floatingCardId = id;
    el.style.width = `${spec.pxWidth}px`;
    el.style.height = `${spec.pxHeight}px`;
    el.style.boxSizing = 'border-box';
    el.style.userSelect = 'text';
    el.style.willChange = 'transform, opacity';

    const onEnter = () => setHoveredCard(id);
    const onLeave = () => setHoveredCard(null);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);

    attachCardSlot(id, el, faceRef.current);
    setSlotEl(el);

    return () => {
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      attachCardSlot(id, null, null);
      setSlotEl(null);
    };
  }, [
    id,
    spec.pxWidth,
    spec.pxHeight,
    isFallbackMode,
    attachCardSlot,
    setHoveredCard,
  ]);

  useEffect(() => {
    if (!isFallbackMode && slotEl && faceRef.current) {
      attachCardSlot(id, slotEl, faceRef.current);
    }
  }, [id, slotEl, isFallbackMode, attachCardSlot]);

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, a, input, select, textarea')) {
      return;
    }
    if (activeCardId !== id) {
      focusCard(id);
    }
  };

  if (isFallbackMode) {
    const isWide = id === 'hero' || id === 'final' || id === 'perf-main';
    const isFocused = activeCardId === id;
    return (
      <div
        ref={faceRef}
        data-hovered={fallbackHovered ? 'true' : 'false'}
        data-focused={isFocused ? 'true' : 'false'}
        onClick={handleCardClick}
        onPointerEnter={() => setFallbackHovered(true)}
        onPointerLeave={() => {
          setFallbackHovered(false);
          if (faceRef.current) {
            faceRef.current.style.setProperty('--spot-alpha', '0');
          }
        }}
        onPointerMove={(e) => {
          if (!faceRef.current) return;
          const rect = faceRef.current.getBoundingClientRect();
          const x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 100;
          const y = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 100;
          faceRef.current.style.setProperty('--mx', `${x.toFixed(1)}%`);
          faceRef.current.style.setProperty('--my', `${y.toFixed(1)}%`);
          faceRef.current.style.setProperty('--spot-alpha', '1');
        }}
        className={`monochrome-orbit-card relative overflow-hidden rounded-[24px] cursor-pointer ${
          isWide ? 'md:col-span-2' : ''
        } ${className}`}
      >
        <div
          className="monochrome-orbit-card-sheen pointer-events-none absolute inset-0 rounded-[inherit]"
          aria-hidden="true"
        />
        <div
          className="monochrome-orbit-card-spotlight pointer-events-none absolute inset-0 rounded-[inherit]"
          aria-hidden="true"
        />
        <div
          className="monochrome-orbit-card-rim pointer-events-none absolute inset-0 rounded-[inherit]"
          aria-hidden="true"
        />
        <div className="relative z-10 h-full">{children}</div>
      </div>
    );
  }

  if (!slotEl) return null;

  return createPortal(
    <div
      ref={faceRef}
      onClick={handleCardClick}
      className={`monochrome-orbit-card relative h-full w-full overflow-hidden rounded-[24px] cursor-pointer ${className}`}
    >
      {/* Subtle architectural glass reflection sheen */}
      <div
        className="monochrome-orbit-card-sheen pointer-events-none absolute inset-0 rounded-[inherit]"
        aria-hidden="true"
      />
      {/* Mouse-tracking soft white radial surface spotlight */}
      <div
        className="monochrome-orbit-card-spotlight pointer-events-none absolute inset-0 rounded-[inherit]"
        aria-hidden="true"
      />
      {/* Mouse-tracking silver-white border illumination */}
      <div
        className="monochrome-orbit-card-rim pointer-events-none absolute inset-0 rounded-[inherit]"
        aria-hidden="true"
      />
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>,
    slotEl
  );
};
