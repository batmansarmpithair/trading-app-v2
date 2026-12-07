import React, { useEffect, useRef, useState } from 'react';

interface FieldParticle {
  x: number;
  y: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  size: number;
  baseAlpha: number;
  phase: number;
  shimmerSpeed: number;
  depth: number;
  isAccent: boolean;
}

/**
 * Full-viewport interactive particle distortion field:
 * Populates the entire background with a fine, shimmering particle lattice
 * (no brand text or wordmark) that ripples, scatters, and swirls smoothly
 * wherever the cursor moves, then settles elastically back to home positions.
 */
export const ParticleTypographyCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onMq);
    return () => mq.removeEventListener('change', onMq);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let particles: FieldParticle[] = [];
    let rafId: number | null = null;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const pointer = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      active: false,
    };

    const hw = navigator.hardwareConcurrency ?? 8;
    const isLowPower = hw <= 4;

    const buildParticleField = () => {
      width = Math.max(300, window.innerWidth);
      height = Math.max(240, window.innerHeight);
      const isCompact = width < 640;
      dpr = Math.min(window.devicePixelRatio || 1, isLowPower ? 1.25 : 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Adaptive spacing keeps particle density crisp while capping GPU/CPU load
      const maxParticles = isCompact ? 950 : isLowPower ? 1400 : 2600;
      const area = width * height;
      const spacing = Math.max(
        isCompact ? 26 : 22,
        Math.ceil(Math.sqrt(area / maxParticles))
      );

      const cols = Math.ceil(width / spacing);
      const rows = Math.ceil(height / spacing);
      const offsetX = (width - (cols - 1) * spacing) * 0.5;
      const offsetY = (height - (rows - 1) * spacing) * 0.5;

      const nextParticles: FieldParticle[] = [];

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const tx = offsetX + c * spacing;
          const ty = offsetY + r * spacing;
          const hash = Math.abs(Math.sin(c * 12.9898 + r * 78.233) * 43758.5453) % 1;
          const isAccent = hash > 0.91;
          const depth = 0.55 + hash * 0.55;

          nextParticles.push({
            x: tx + (Math.random() - 0.5) * 18,
            y: ty + (Math.random() - 0.5) * 18,
            tx,
            ty,
            vx: 0,
            vy: 0,
            size: isAccent ? 1.65 : 1.1 + (hash % 0.65),
            baseAlpha: isAccent ? 0.52 : 0.2 + hash * 0.42,
            phase: hash * Math.PI * 2,
            shimmerSpeed: 0.9 + hash * 1.4,
            depth,
            isAccent,
          });
        }
      }

      // Sparse floating ambient dust between lattice nodes for extra depth
      const dustCount = isCompact ? 40 : isLowPower ? 65 : 120;
      for (let i = 0; i < dustCount && nextParticles.length < maxParticles + dustCount; i++) {
        const rx = Math.random() * width;
        const ry = Math.random() * height;
        nextParticles.push({
          x: rx,
          y: ry,
          tx: rx,
          ty: ry,
          vx: 0,
          vy: 0,
          size: 0.75 + Math.random() * 0.6,
          baseAlpha: 0.14 + Math.random() * 0.18,
          phase: Math.random() * Math.PI * 2,
          shimmerSpeed: 0.7 + Math.random() * 1.1,
          depth: 0.35 + Math.random() * 0.4,
          isAccent: i % 6 === 0,
        });
      }

      particles = nextParticles;
    };

    const handleMove = (clientX: number, clientY: number) => {
      const nx = clientX;
      const ny = clientY;
      pointer.vx = pointer.active ? nx - pointer.x : 0;
      pointer.vy = pointer.active ? ny - pointer.y : 0;
      pointer.x = nx;
      pointer.y = ny;
      pointer.active = true;
    };

    const onPointerMove = (e: PointerEvent) => handleMove(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        handleMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onPointerLeave = () => {
      pointer.active = false;
    };

    let isHidden = document.hidden;
    const onVisibility = () => {
      isHidden = document.hidden;
      if (!isHidden && rafId === null) {
        rafId = requestAnimationFrame(render);
      }
    };

    const onResize = () => {
      buildParticleField();
    };

    const startTime = performance.now();

    const render = (now: number) => {
      if (isHidden) {
        rafId = null;
        return;
      }

      const elapsed = (now - startTime) * 0.001;
      ctx.clearRect(0, 0, width, height);

      const disturbRadius = width < 640 ? 92 : 132;
      const disturbSq = disturbRadius * disturbRadius;
      const attractRadius = disturbRadius * 1.75;
      const attractSq = attractRadius * attractRadius;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < disturbSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / disturbRadius;
            const force = falloff * 3.4 * p.depth;
            const invDist = 1 / dist;
            // Radial push + subtle tangential swirl + cursor wake
            p.vx += dx * invDist * force - dy * invDist * falloff * 0.55 + pointer.vx * 0.085;
            p.vy += dy * invDist * force + dx * invDist * falloff * 0.55 + pointer.vy * 0.085;
          } else if (distSq < attractSq && distSq > disturbSq) {
            const dist = Math.sqrt(distSq);
            const pull = (1 - dist / attractRadius) * 0.24;
            p.vx -= (dx / dist) * pull;
            p.vy -= (dy / dist) * pull;
          }
        }

        // Elastic spring return to home lattice coordinate
        const homeDx = p.tx - p.x;
        const homeDy = p.ty - p.y;
        p.vx += homeDx * 0.046;
        p.vy += homeDy * 0.046;

        // Smooth viscous damping
        p.vx *= 0.85;
        p.vy *= 0.85;

        p.x += p.vx;
        p.y += p.vy;

        const speed = Math.abs(p.vx) + Math.abs(p.vy);
        const shimmer = 0.72 + 0.28 * Math.sin(elapsed * p.shimmerSpeed + p.phase);
        const dynamicAlpha = Math.min(1, p.baseAlpha * shimmer + speed * 0.045);

        if (speed > 0.75) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 1.45, p.y - p.vy * 1.45);
          ctx.strokeStyle = p.isAccent
            ? `rgba(212, 175, 55, ${Math.min(0.9, dynamicAlpha * 0.85).toFixed(3)})`
            : `rgba(248, 250, 252, ${Math.min(0.88, dynamicAlpha * 0.72).toFixed(3)})`;
          ctx.lineWidth = p.size;
          ctx.stroke();
        } else {
          ctx.fillStyle = p.isAccent
            ? `rgba(212, 175, 55, ${dynamicAlpha.toFixed(3)})`
            : `rgba(248, 250, 252, ${dynamicAlpha.toFixed(3)})`;
          ctx.fillRect(p.x, p.y, p.size, p.size);
        }
      }

      pointer.vx *= 0.5;
      pointer.vy *= 0.5;

      rafId = requestAnimationFrame(render);
    };

    buildParticleField();
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(render);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reducedMotion]);

  if (reducedMotion) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-30"
        style={{
          backgroundImage:
            'radial-gradient(rgba(248, 250, 252, 0.45) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
};

export const ParticleDistortionCanvas = ParticleTypographyCanvas;
