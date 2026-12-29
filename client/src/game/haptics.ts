export type HapticPattern = 'pop' | 'throw' | 'hit' | 'smear' | 'celebrate';

const PATTERN_MS: Record<HapticPattern, number | number[]> = {
  pop: 18,
  throw: 28,
  hit: [38, 28, 42],
  smear: [45, 25, 60],
  celebrate: [25, 30, 35, 30, 50],
};

/**
 * Optional vibration feedback helper for Android browsers.
 * Safely degrades to a no-op when unsupported or blocked.
 */
export function triggerHaptic(pattern: HapticPattern): void {
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(PATTERN_MS[pattern]);
    }
  } catch {
    // Ignore browser security or device errors so gameplay is never affected.
  }
}
