'use client';

import { Type } from 'lucide-react';
import {
  MIN_FONT_SCALE,
  MAX_FONT_SCALE,
  STEP_FONT_SCALE,
  useFontScale,
} from '@/lib/font-scale';
import styles from './FontSizeSwitcher.module.css';

const PRESETS: { value: number; label: string }[] = [
  { value: 90, label: '精簡 90%' },
  { value: 100, label: '標準 100%' },
  { value: 115, label: '放大 115%' },
  { value: 130, label: '長輩 130%' },
];

/**
 * 字體大小百分比調整器（80% – 150%，支援 A- / 滑桿 / A+ / 快速預設）
 */
export default function FontSizeSwitcher() {
  const { scale, setScale, stepDown, stepUp, resetScale, canDecrease, canIncrease } = useFontScale();

  return (
    <div className={styles.container}>
      <div className={styles.headerRow}>
        <div className={styles.label}>
          <Type size={16} />
          字體大小調整
        </div>
        <button
          type="button"
          className={styles.resetBadge}
          onClick={resetScale}
          title="點擊恢復預設 100%"
        >
          {scale}%{scale !== 100 ? ' · 重設' : ''}
        </button>
      </div>

      <div className={styles.stepperRow}>
        <button
          type="button"
          className={styles.stepBtn}
          onClick={stepDown}
          disabled={!canDecrease}
          aria-label="縮小字體"
        >
          A-
        </button>
        <input
          type="range"
          min={MIN_FONT_SCALE}
          max={MAX_FONT_SCALE}
          step={STEP_FONT_SCALE}
          value={scale}
          onChange={(e) => setScale(Number(e.target.value))}
          className={styles.slider}
          aria-label="字體縮放百分比"
        />
        <button
          type="button"
          className={`${styles.stepBtn} ${styles.stepBtnLarge}`}
          onClick={stepUp}
          disabled={!canIncrease}
          aria-label="放大字體"
        >
          A+
        </button>
      </div>

      <div className={styles.options}>
        {PRESETS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`${styles.option} ${scale === opt.value ? styles.active : ''}`}
            onClick={() => setScale(opt.value)}
            aria-pressed={scale === opt.value}
          >
            <span className={styles.optionLabel}>{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
