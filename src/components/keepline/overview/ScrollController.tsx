import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  OVERVIEW_CARD_ORDER,
  SCENE_CHECKPOINTS,
  type OverviewCardId,
  type SceneCheckpoint,
} from './overviewTypes';
import { ThreeDScene } from './ThreeDScene';

gsap.registerPlugin(ScrollTrigger);

interface ScrollControllerProps {
  reducedMotion: boolean;
  onBindJump?: (jumpFn: (checkpointId: SceneCheckpoint['id']) => void) => void;
  children: React.ReactNode;
}

export const ScrollController: React.FC<ScrollControllerProps> = ({
  reducedMotion,
  onBindJump,
  children,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef<number>(0);
  const stRef = useRef<ScrollTrigger | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const [activeIndex, setActiveIndex] = useState<number>(0);

  const totalCards = OVERVIEW_CARD_ORDER.length;
  const activeCardId = OVERVIEW_CARD_ORDER[activeIndex] ?? 'hero';

  const scrollToCardIndex = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(totalCards - 1, index));
      const targetProgress = clamped / Math.max(totalCards - 1, 1);

      if (reducedMotion) {
        progressRef.current = targetProgress;
        setActiveIndex(clamped);
        return;
      }

      const st = stRef.current;
      if (st) {
        const targetScroll = st.start + (st.end - st.start) * targetProgress;
        window.scrollTo({
          top: targetScroll,
          behavior: 'smooth',
        });
      }
    },
    [reducedMotion, totalCards]
  );

  const focusCard = useCallback(
    (id: OverviewCardId) => {
      const idx = OVERVIEW_CARD_ORDER.indexOf(id);
      if (idx >= 0) {
        scrollToCardIndex(idx);
      }
    },
    [scrollToCardIndex]
  );

  const jumpToCheckpoint = useCallback(
    (checkpointId: SceneCheckpoint['id']) => {
      const cp = SCENE_CHECKPOINTS.find((c) => c.id === checkpointId);
      if (!cp) return;
      focusCard(cp.cardId);
    },
    [focusCard]
  );

  useLayoutEffect(() => {
    onBindJump?.(jumpToCheckpoint);
  }, [onBindJump, jumpToCheckpoint]);

  useLayoutEffect(() => {
    if (reducedMotion || !trackRef.current) {
      progressRef.current = 0;
      stRef.current = null;
      return;
    }

    const ctx = gsap.context(() => {
      const driver = { p: 0 };

      const masterTl = gsap.timeline({ paused: true });
      masterTl.to(driver, { p: 1, duration: 1, ease: 'none' });

      const st = ScrollTrigger.create({
        trigger: trackRef.current,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.55,
        animation: masterTl,
        onUpdate: () => {
          const val = driver.p;
          progressRef.current = val;
          const nearest = Math.round(val * (totalCards - 1));
          const clamped = Math.max(0, Math.min(totalCards - 1, nearest));
          setActiveIndex((prev) => (prev === clamped ? prev : clamped));
        },
      });

      stRef.current = st;
    }, trackRef);

    const handleResize = () => ScrollTrigger.refresh();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      stRef.current = null;
      ctx.revert();
    };
  }, [reducedMotion, totalCards]);

  // Keyboard & touch swipe orbital navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        scrollToCardIndex(activeIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        scrollToCardIndex(activeIndex - 1);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      touchStartXRef.current = e.touches[0].clientX;
      touchStartYRef.current = e.touches[0].clientY;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (
        touchStartXRef.current === null ||
        touchStartYRef.current === null ||
        e.changedTouches.length === 0
      ) {
        return;
      }
      const dx = e.changedTouches[0].clientX - touchStartXRef.current;
      const dy = e.changedTouches[0].clientY - touchStartYRef.current;
      touchStartXRef.current = null;
      touchStartYRef.current = null;

      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx < 0) {
          scrollToCardIndex(activeIndex + 1);
        } else {
          scrollToCardIndex(activeIndex - 1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [activeIndex, scrollToCardIndex]);

  if (reducedMotion) {
    return (
      <ThreeDScene
        progressRef={progressRef}
        activeCardId={activeCardId}
        onFocusCard={focusCard}
        reducedMotion={true}
      >
        {children}
      </ThreeDScene>
    );
  }

  return (
    <div ref={trackRef} className="relative w-full" style={{ height: '720vh' }}>
      <ThreeDScene
        progressRef={progressRef}
        activeCardId={activeCardId}
        onFocusCard={focusCard}
        reducedMotion={false}
      >
        {children}
      </ThreeDScene>
    </div>
  );
};
