'use client';

import { useFontScale } from '@/lib/font-scale';
import styles from './FontScaleControl.module.css';

interface FontScaleControlProps {
  compact?: boolean;
}

/**
 * 精巧字體縮放控制列（A- | 100% | A+）
 * 可置於 TopNav、MobileToolbar 等各頁面即時調整全站字級百分比。
 */
export default function FontScaleControl({ compact = false }: FontScaleControlProps) {
  const { scale, stepDown, stepUp, resetScale, canDecrease, canIncrease } = useFontScale();

  return (
    <div
      className={`${styles.wrapper} ${compact ? styles.compact : ''}`}
      role="group"
      aria-label="字體大小調整"
    >
      <button
        type="button"
        className={styles.stepBtn}
        onClick={stepDown}
        disabled={!canDecrease}
        aria-label="縮小字體"
        title="縮小字體 (A-)"
      >
        A-
      </button>
      <button
        type="button"
        className={`${styles.percentBtn} ${scale !== 100 ? styles.percentActive : ''}`}
        onClick={resetScale}
        aria-label={`目前字體大小 ${scale}%，點擊恢復 100%`}
        title="點擊恢復預設 100%"
      >
        {scale}%
      </button>
      <button
        type="button"
        className={styles.stepBtn}
        onClick={stepUp}
        disabled={!canIncrease}
        aria-label="放大字體"
        title="放大字體 (A+)"
      >
        A+
      </button>
    </div>
  );
}
