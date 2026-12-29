import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface VirtualJoystickProps {
  onChange: (x: number, y: number) => void;
  disabled?: boolean;
}

const MAX_RADIUS = 44;
const DEAD_ZONE = 0.08;
const EMIT_EPSILON = 0.012;

/**
 * Low-latency analog virtual joystick using Pointer Events with cached geometry,
 * direct GPU transform writes (zero React re-renders during drag), and independent
 * pointerId capture so dragging never interferes with simultaneous action buttons.
 */
export function VirtualJoystick({ onChange, disabled = false }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number } | null>(null);
  const lastEmittedRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setKnobTransform = useCallback((x: number, y: number) => {
    const knob = knobRef.current;
    if (knob) {
      knob.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }, []);

  const cacheCenter = useCallback(() => {
    const base = baseRef.current;
    if (!base) return null;
    const rect = base.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const center = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    centerRef.current = center;
    return center;
  }, []);

  useEffect(() => {
    const clearCache = () => {
      centerRef.current = null;
    };
    window.addEventListener('resize', clearCache);
    window.addEventListener('orientationchange', clearCache);
    return () => {
      window.removeEventListener('resize', clearCache);
      window.removeEventListener('orientationchange', clearCache);
    };
  }, []);

  const emitIfChanged = useCallback((vx: number, vy: number, force = false) => {
    const prev = lastEmittedRef.current;
    if (
      force ||
      Math.abs(vx - prev.x) >= EMIT_EPSILON ||
      Math.abs(vy - prev.y) >= EMIT_EPSILON
    ) {
      lastEmittedRef.current = { x: vx, y: vy };
      onChangeRef.current(vx, vy);
    }
  }, []);

  const updateFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const center = centerRef.current ?? cacheCenter();
      if (!center) return;
      const dx = clientX - center.x;
      const dy = clientY - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 0.001) {
        setKnobTransform(0, 0);
        emitIfChanged(0, 0);
        return;
      }

      const clampedDist = dist > MAX_RADIUS ? MAX_RADIUS : dist;
      const invDist = 1 / dist;
      const dirX = dx * invDist;
      const dirY = dy * invDist;

      setKnobTransform(dirX * clampedDist, dirY * clampedDist);

      const normMag = clampedDist / MAX_RADIUS;
      if (normMag < DEAD_ZONE) {
        emitIfChanged(0, 0);
        return;
      }

      // Smooth remapping from [DEAD_ZONE..1] to [0..1] for responsive 360° control
      const remapped = (normMag - DEAD_ZONE) / (1 - DEAD_ZONE);
      emitIfChanged(dirX * remapped, dirY * remapped);
    },
    [cacheCenter, emitIfChanged, setKnobTransform],
  );

  const resetStick = useCallback(() => {
    pointerIdRef.current = null;
    centerRef.current = null;
    setActive(false);
    setKnobTransform(0, 0);
    emitIfChanged(0, 0, true);
  }, [emitIfChanged, setKnobTransform]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || pointerIdRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    pointerIdRef.current = event.pointerId;
    cacheCenter();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some browsers reject capture on synthetic events.
    }
    setActive(true);
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors if pointer was already lost.
    }
    resetStick();
  };

  const handleLostPointerCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    resetStick();
  };

  return (
    <div
      className="touch-control pointer-events-auto flex flex-col items-center select-none"
      data-testid="mobile-joystick"
    >
      <div
        ref={baseRef}
        role="application"
        aria-label="Movement joystick"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handleLostPointerCapture}
        className={`touch-control relative flex h-[116px] w-[116px] items-center justify-center rounded-full border-2 landscape:h-[108px] landscape:w-[108px] ${
          active
            ? 'border-[#f2c14e]/95 bg-[#241610]/78'
            : 'border-[#c89854]/60 bg-[#1f130d]/55'
        } backdrop-blur-[2px] ${disabled ? 'opacity-40' : ''}`}
      >
        {/* Subtle cardinal direction markers */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border-t-2 border-l-2 border-[#f2d699]/60"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border-r-2 border-b-2 border-[#f2d699]/60"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2 h-1.5 w-1.5 -translate-y-1/2 rotate-45 border-b-2 border-l-2 border-[#f2d699]/60"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-2 h-1.5 w-1.5 -translate-y-1/2 rotate-45 border-t-2 border-r-2 border-[#f2d699]/60"
        />

        {/* Inner dead-zone ring */}
        <span
          aria-hidden="true"
          className="pointer-events-none h-9 w-9 rounded-full border border-[#e6be78]/25"
        />

        {/* Draggable thumb knob (GPU-composited direct transform for zero drag lag) */}
        <div
          ref={knobRef}
          aria-hidden="true"
          className={`pointer-events-none absolute h-[52px] w-[52px] rounded-full border-2 shadow-lg will-change-transform ${
            active
              ? 'border-[#ffe5a3] bg-[#d98c37]'
              : 'border-[#e6be78]/90 bg-[#8d522f]/90'
          }`}
          style={{ transform: 'translate3d(0px, 0px, 0)' }}
        />
      </div>
    </div>
  );
}
