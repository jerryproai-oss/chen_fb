/**
 * 脈壓差 (Pulse Pressure, PP) 計算與臨床參考分級工具
 *
 * 計算公式：脈壓差 = 收縮壓 - 舒張壓 (mmHg)
 * 臨床參考值（依心臟內科／Mayo Clinic／Cleveland Clinic 衛教共識）：
 * - 正常範圍：30 – 50 mmHg（理想值約 40 mmHg，例如 120/80 mmHg）
 * - 略高觀察：51 – 60 mmHg（建議持續追蹤血壓與生活型態）
 * - 脈壓差過大（Widened）：> 60 mmHg（常與動脈硬化、大血管彈性下降相關）
 * - 脈壓差過小（Narrowed）：< 30 mmHg（可能反映心搏輸出量偏低或周邊阻力異常）
 */

export const PULSE_PRESSURE_THRESHOLDS = {
  minNormal: 30,
  idealMax: 50,
  highAlert: 60,
} as const;

export type PulsePressureStatus = 'narrow' | 'normal' | 'borderline' | 'wide';

export function calcPulsePressure(
  systolic: number | null | undefined,
  diastolic: number | null | undefined,
): number | null {
  if (systolic == null || diastolic == null) return null;
  if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) return null;
  return Math.round((systolic - diastolic) * 10) / 10;
}

export function getPulsePressureInfo(pp: number): {
  status: PulsePressureStatus;
  label: string;
  shortLabel: string;
  isAbnormal: boolean;
} {
  if (pp < PULSE_PRESSURE_THRESHOLDS.minNormal) {
    return {
      status: 'narrow',
      label: '偏小（< 30 mmHg）',
      shortLabel: '偏小',
      isAbnormal: true,
    };
  }
  if (pp > PULSE_PRESSURE_THRESHOLDS.highAlert) {
    return {
      status: 'wide',
      label: '過大（> 60 mmHg）',
      shortLabel: '過大',
      isAbnormal: true,
    };
  }
  if (pp > PULSE_PRESSURE_THRESHOLDS.idealMax) {
    return {
      status: 'borderline',
      label: '略高（51–60 mmHg）',
      shortLabel: '略高',
      isAbnormal: false,
    };
  }
  return {
    status: 'normal',
    label: '正常（30–50 mmHg）',
    shortLabel: '正常',
    isAbnormal: false,
  };
}
