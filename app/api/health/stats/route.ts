import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withTerminalOrAuth } from '@/lib/auth/middleware';
import {
  UUID_PATTERN,
  canViewHealthData,
  getDefaultFamilyHealthUserId,
} from '@/lib/health/access';
import {
  calcPulsePressure,
  PULSE_PRESSURE_THRESHOLDS,
} from '@/lib/health/pulse-pressure';

/**
 * GET /api/health/stats
 *
 * 取得健康記錄統計數據。
 *
 * Query params:
 * - days: 統計天數 (預設 30)
 * - userId: 目標使用者 ID (預設為自己)
 *
 * 回傳每個指標的平均值、最高值、最低值、筆數，
 * 以及異常值統計。
 */
export const GET = withTerminalOrAuth(async (actor, req: NextRequest) => {
  const { searchParams } = new URL(req.url);

  // ── 參數解析 ─────────────────────────────────────
  const daysParam = searchParams.get('days');
  const days = Math.min(Math.max(parseInt(daysParam || '30', 10) || 30, 1), 365);

  let targetUserId: string | null = searchParams.get('userId');
  if (!targetUserId) {
    targetUserId =
      actor.kind === 'user'
        ? actor.user.id
        : await getDefaultFamilyHealthUserId();
  }

  if (!targetUserId) {
    return NextResponse.json({
      days,
      totalRecords: 0,
      stats: {
        bp: { avg_sys: null, avg_dia: null, max_sys: null, max_dia: null, min_sys: null, min_dia: null, avg_pp: null, max_pp: null, min_pp: null, count: 0 },
        heartRate: { avg: null, max: null, min: null, count: 0 },
        bloodSugar: { avg: null, max: null, min: null, count: 0 },
        temperature: { avg: null, max: null, min: null, count: 0 },
        weight: { avg: null, max: null, min: null, count: 0 },
        bodyFat: { avg: null, max: null, min: null, count: 0 },
        oxygenSat: { avg: null, max: null, min: null, count: 0 },
      },
      anomalies: { highBp: 0, highPulsePressure: 0, lowPulsePressure: 0, highHr: 0, lowHr: 0, highSugar: 0, fever: 0, lowOxygen: 0 },
    });
  }

  if (!UUID_PATTERN.test(targetUserId)) {
    return NextResponse.json(
      { error: '無效的使用者 ID 格式' },
      { status: 400 },
    );
  }

  // ── 權限驗證 ─────────────────────────────────────
  const allowed = await canViewHealthData(actor, targetUserId);
  if (!allowed) {
    return NextResponse.json(
      { error: '您沒有權限查看此使用者的健康記錄' },
      { status: 403 },
    );
  }

  // ── 查詢區間 ─────────────────────────────────────
  const since = new Date();
  since.setDate(since.getDate() - days);

  const records = await prisma.healthRecord.findMany({
    where: {
      userId: targetUserId,
      recordedAt: { gte: since },
    },
    select: {
      systolic: true,
      diastolic: true,
      heartRate: true,
      bloodSugar: true,
      mealTiming: true,
      temperature: true,
      weight: true,
      bodyFat: true,
      oxygenSat: true,
    },
  });

  // ── 統計計算 ─────────────────────────────────────

  type FieldStats = {
    avg: number | null;
    max: number | null;
    min: number | null;
    count: number;
  };

  function computeStats(values: number[]): FieldStats {
    if (values.length === 0) {
      return { avg: null, max: null, min: null, count: 0 };
    }
    const sum = values.reduce((a, b) => a + b, 0);
    return {
      avg: Math.round((sum / values.length) * 10) / 10,
      max: Math.max(...values),
      min: Math.min(...values),
      count: values.length,
    };
  }

  // 收集各指標的有效數值
  const systolicValues: number[] = [];
  const diastolicValues: number[] = [];
  const pulsePressureValues: number[] = [];
  const heartRateValues: number[] = [];
  const bloodSugarValues: number[] = [];
  const temperatureValues: number[] = [];
  const weightValues: number[] = [];
  const bodyFatValues: number[] = [];
  const oxygenSatValues: number[] = [];

  // 異常值計數
  let highBpCount = 0;            // 血壓 > 140/90
  let highPulsePressureCount = 0; // 脈壓差 > 60
  let lowPulsePressureCount = 0;  // 脈壓差 < 30
  let highHeartRateCount = 0;     // 心率 > 100
  let lowHeartRateCount = 0;      // 心率 < 50
  let highFastingBsCount = 0;     // 空腹血糖 > 126
  let highTempCount = 0;          // 體溫 > 37.5

  for (const r of records) {
    if (r.systolic != null) systolicValues.push(r.systolic);
    if (r.diastolic != null) diastolicValues.push(r.diastolic);
    const pp = calcPulsePressure(r.systolic, r.diastolic);
    if (pp != null) {
      pulsePressureValues.push(pp);
      if (pp > PULSE_PRESSURE_THRESHOLDS.highAlert) highPulsePressureCount++;
      if (pp < PULSE_PRESSURE_THRESHOLDS.minNormal) lowPulsePressureCount++;
    }
    if (r.heartRate != null) heartRateValues.push(r.heartRate);
    if (r.bloodSugar != null) bloodSugarValues.push(r.bloodSugar);
    if (r.temperature != null) temperatureValues.push(r.temperature);
    if (r.weight != null) weightValues.push(r.weight);
    if (r.bodyFat != null) bodyFatValues.push(r.bodyFat);
    if (r.oxygenSat != null) oxygenSatValues.push(r.oxygenSat);

    // 異常值判斷
    if (r.systolic != null && r.diastolic != null) {
      if (r.systolic > 140 || r.diastolic > 90) {
        highBpCount++;
      }
    }

    if (r.heartRate != null) {
      if (r.heartRate > 100) highHeartRateCount++;
      if (r.heartRate < 50) lowHeartRateCount++;
    }

    if (r.bloodSugar != null && r.mealTiming === 'fasting' && r.bloodSugar > 126) {
      highFastingBsCount++;
    }

    if (r.temperature != null && r.temperature > 37.5) {
      highTempCount++;
    }
  }

  // 血氧偏低統計
  let lowOxygenCount = 0;
  for (const v of oxygenSatValues) {
    if (v < 94) lowOxygenCount++;
  }

  const systolicStats = computeStats(systolicValues);
  const diastolicStats = computeStats(diastolicValues);
  const ppStats = computeStats(pulsePressureValues);

  return NextResponse.json({
    days,
    totalRecords: records.length,
    stats: {
      // 血壓合併為 UI 所需的結構（含脈壓差）
      bp: {
        avg_sys: systolicStats.avg,
        avg_dia: diastolicStats.avg,
        max_sys: systolicStats.max,
        max_dia: diastolicStats.max,
        min_sys: systolicStats.min,
        min_dia: diastolicStats.min,
        avg_pp: ppStats.avg,
        max_pp: ppStats.max,
        min_pp: ppStats.min,
        count: systolicStats.count,
      },
      heartRate: computeStats(heartRateValues),
      bloodSugar: computeStats(bloodSugarValues),
      temperature: computeStats(temperatureValues),
      weight: computeStats(weightValues),
      bodyFat: computeStats(bodyFatValues),
      oxygenSat: computeStats(oxygenSatValues),
    },
    anomalies: {
      highBp: highBpCount,
      highPulsePressure: highPulsePressureCount,
      lowPulsePressure: lowPulsePressureCount,
      highHr: highHeartRateCount,
      lowHr: lowHeartRateCount,
      highSugar: highFastingBsCount,
      fever: highTempCount,
      lowOxygen: lowOxygenCount,
    },
  });
});
