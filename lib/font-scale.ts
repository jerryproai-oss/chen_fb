'use client';

import { useState, useEffect, useCallback } from 'react';

export const MIN_FONT_SCALE = 80;
export const MAX_FONT_SCALE = 150;
export const STEP_FONT_SCALE = 5;
export const DEFAULT_FONT_SCALE = 100;
export const FONT_SCALE_STORAGE_KEY = 'shiri-font-scale';
const LEGACY_FONT_SIZE_KEY = 'shiri-font-size';
const FONT_SCALE_EVENT = 'shiri-font-scale-change';

export function clampFontScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FONT_SCALE;
  const rounded = Math.round(value / STEP_FONT_SCALE) * STEP_FONT_SCALE;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, rounded));
}

export function readSavedFontScale(): number {
  if (typeof window === 'undefined') return DEFAULT_FONT_SCALE;
  try {
    const raw = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed >= MIN_FONT_SCALE && parsed <= MAX_FONT_SCALE) {
        return clampFontScale(parsed);
      }
    }
    const legacy = window.localStorage.getItem(LEGACY_FONT_SIZE_KEY);
    if (legacy === 'small') return 90;
    if (legacy === 'large') return 115;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_FONT_SCALE;
}

export function applyFontScale(nextScale: number): number {
  const clamped = clampFontScale(nextScale);
  if (typeof document !== 'undefined') {
    document.documentElement.style.fontSize = `${clamped}%`;
    document.documentElement.removeAttribute('data-font-size');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, String(clamped));
      window.localStorage.removeItem(LEGACY_FONT_SIZE_KEY);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent<number>(FONT_SCALE_EVENT, { detail: clamped }));
  }
  return clamped;
}

export function useFontScale() {
  const [scale, setScaleState] = useState<number>(DEFAULT_FONT_SCALE);

  useEffect(() => {
    setScaleState(readSavedFontScale());

    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<number>).detail;
      if (typeof detail === 'number') {
        setScaleState(clampFontScale(detail));
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === FONT_SCALE_STORAGE_KEY) {
        setScaleState(readSavedFontScale());
      }
    };

    window.addEventListener(FONT_SCALE_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(FONT_SCALE_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setScale = useCallback((next: number) => {
    const applied = applyFontScale(next);
    setScaleState(applied);
  }, []);

  const stepDown = useCallback(() => {
    setScale(scale - STEP_FONT_SCALE);
  }, [scale, setScale]);

  const stepUp = useCallback(() => {
    setScale(scale + STEP_FONT_SCALE);
  }, [scale, setScale]);

  const resetScale = useCallback(() => {
    setScale(DEFAULT_FONT_SCALE);
  }, [setScale]);

  return {
    scale,
    setScale,
    stepDown,
    stepUp,
    resetScale,
    canDecrease: scale > MIN_FONT_SCALE,
    canIncrease: scale < MAX_FONT_SCALE,
  };
}
