import { useCallback, useEffect, useState } from 'react';

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface OrientationWithLock {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
}

function tryLockLandscape(): void {
  const orientation = (typeof screen !== 'undefined' ? screen.orientation : undefined) as
    | OrientationWithLock
    | undefined;
  if (orientation?.lock) {
    void orientation.lock('landscape').catch(() => {
      // Orientation lock is only supported in some browsers (e.g. Chrome Android fullscreen).
    });
  }
}

function tryUnlockOrientation(): void {
  const orientation = (typeof screen !== 'undefined' ? screen.orientation : undefined) as
    | OrientationWithLock
    | undefined;
  try {
    orientation?.unlock?.();
  } catch {
    // Ignore unsupported unlock calls.
  }
}

function detectPortrait(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return window.innerHeight > window.innerWidth && window.innerWidth < 900;
}

/**
 * Manages native Fullscreen API with landscape orientation lock request
 * (when supported by the browser) and a safe CSS fallback for restricted iframes.
 */
export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPortrait, setIsPortrait] = useState<boolean>(() => detectPortrait());

  useEffect(() => {
    const doc = document as FullscreenDocument;
    const syncFullscreen = () => {
      const nativeActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(nativeActive);
      if (nativeActive) {
        tryLockLandscape();
      } else {
        tryUnlockOrientation();
      }
    };
    const syncOrientation = () => setIsPortrait(detectPortrait());

    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
    };
  }, []);

  const enterLandscapeFullscreen = useCallback(async () => {
    const root = document.documentElement as FullscreenElement;
    try {
      if (root.requestFullscreen) {
        await root.requestFullscreen();
        setIsFullscreen(true);
        tryLockLandscape();
        return;
      }
      if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
        setIsFullscreen(true);
        tryLockLandscape();
        return;
      }
    } catch {
      // Gracefully fall through to expanded mode and best-effort orientation request.
    }
    setIsFullscreen(true);
    tryLockLandscape();
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const nativeActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (nativeActive) {
      tryUnlockOrientation();
      try {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        setIsFullscreen(false);
      }
      return;
    }

    if (isFullscreen) {
      tryUnlockOrientation();
      setIsFullscreen(false);
      return;
    }

    await enterLandscapeFullscreen();
  }, [enterLandscapeFullscreen, isFullscreen]);

  return { isFullscreen, isPortrait, toggleFullscreen, enterLandscapeFullscreen };
}
