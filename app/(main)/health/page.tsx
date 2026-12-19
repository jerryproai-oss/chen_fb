'use client';

import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowLeft, Plus, X, Pencil, Trash2, Download, Share2,
  Heart, Activity, Droplets, Thermometer, Weight, Wind,
  FileText, BookOpen, ChevronDown, ChevronUp, AlertTriangle,
} from 'lucide-react';
import Avatar from '@/components/ui/Avatar';
import HelpGuide from '@/components/ui/HelpGuide';
import { healthHelp } from '@/lib/constants/help-content';
import { calcPulsePressure, getPulsePressureInfo } from '@/lib/health/pulse-pressure';
import { HEALTH_GUIDES, type HealthGuideId } from '@/lib/health/health-guides';
import Link from 'next/link';
import styles from './page.module.css';

// recharts 圖表元件 — 動態載入避免 SSR 問題
const HealthCharts = dynamic(
  () => import('./HealthCharts'),
  { ssr: false, loading: () => <div className={styles.chartWrap} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>載入圖表中...</div> }
);

// PDF 匯出元件 — 動態載入（含 jspdf）
const PdfExport = dynamic(
  () => import('./PdfExport'),
  { ssr: false }
);

// ── 指標定義（含說明）─────────────────────────────────────────

const METRIC_INFO = {
  bp: {
    label: '血壓 / 脈壓差',
    icon: Heart,
    color: '#e53935',
    desc: '收縮壓（高壓）與舒張壓（低壓），正常值約 120/80 mmHg（高血壓標準 ≥ 140/90）。脈壓差 = 收縮壓 − 舒張壓，正常約 30–50 mmHg（理想約 40），大於 60 mmHg 注意血管彈性下降、小於 30 mmHg 注意心輸出偏低。',
    normalRange: '120/80 mmHg｜脈壓差 30-50 mmHg',
  },
  hr: {
    label: '心率',
    icon: Activity,
    color: '#ff9800',
    desc: '每分鐘心跳次數。靜止心率正常範圍 60-100 bpm。運動員可能更低（40-60）。長期偏高或偏低都應就醫。',
    normalRange: '60-100 bpm',
  },
  sugar: {
    label: '血糖',
    icon: Droplets,
    color: '#9c27b0',
    desc: '血液中的葡萄糖濃度。空腹正常值 70-100 mg/dL，飯後 2 小時正常值 < 140 mg/dL。空腹 ≥ 126 mg/dL 可能為糖尿病。',
    normalRange: '空腹 70-100 mg/dL',
  },
  weight: {
    label: '體重',
    icon: Weight,
    color: '#2196f3',
    desc: '體重變化趨勢。可搭配體脂率一起追蹤。BMI = 體重(kg) ÷ 身高(m)²，正常範圍 18.5-24.9。',
    normalRange: 'BMI 18.5-24.9',
  },
  temp: {
    label: '體溫',
    icon: Thermometer,
    color: '#ff5722',
    desc: '正常體溫約 36.1-37.2°C。超過 37.5°C 視為發燒，超過 38.5°C 為高燒，應及時就醫。',
    normalRange: '36.1-37.2°C',
  },
  oxygen: {
    label: '血氧',
    icon: Wind,
    color: '#009688',
    desc: '血液中的氧飽和度。正常值 95-100%。低於 94% 視為偏低，低於 90% 需立即就醫。',
    normalRange: '95-100%',
  },
} as const;

type MetricKey = keyof typeof METRIC_INFO;

const MEAL_LABELS: Record<string, string> = {
  fasting: '空腹',
  before: '飯前',
  after: '飯後',
};

const PERIOD_OPTIONS = [
  { value: 7, label: '7天' },
  { value: 30, label: '30天' },
  { value: 90, label: '90天' },
  { value: 180, label: '半年' },
  { value: 365, label: '一年' },
];

// ── 型別定義 ──────────────────────────────────────────────────

interface HealthRecord {
  id: string;
  recordedAt: string;
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  bloodSugar: number | null;
  mealTiming: string | null;
  temperature: number | null;
  weight: number | null;
  bodyFat: number | null;
  oxygenSat: number | null;
  note: string | null;
}

interface HealthStats {
  bp: {
    avg_sys: number;
    avg_dia: number;
    max_sys: number;
    max_dia: number;
    min_sys: number;
    min_dia: number;
    avg_pp: number | null;
    max_pp: number | null;
    min_pp: number | null;
    count: number;
  };
  heartRate: { avg: number; max: number; min: number; count: number };
  bloodSugar: { avg: number; max: number; min: number; count: number };
  weight: { avg: number; max: number; min: number; count: number };
  temperature: { avg: number; max: number; min: number; count: number };
  oxygenSat: { avg: number; max: number; min: number; count: number };
  anomalies: {
    highBp: number;
    highPulsePressure: number;
    lowPulsePressure: number;
    lowHr: number;
    highHr: number;
    highSugar: number;
    fever: number;
    lowOxygen: number;
  };
}

interface ShareUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

interface FormData {
  recordedAt: string;
  systolic: string;
  diastolic: string;
  heartRate: string;
  bloodSugar: string;
  mealTiming: string;
  temperature: string;
  weight: string;
  bodyFat: string;
  oxygenSat: string;
  note: string;
}

/** 取得本地時間字串（格式：YYYY-MM-DDTHH:mm），供 datetime-local 使用 */
function getLocalDateTimeString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${h}:${min}`;
}

const defaultForm = (): FormData => ({
  recordedAt: getLocalDateTimeString(),
  systolic: '', diastolic: '', heartRate: '',
  bloodSugar: '', mealTiming: '',
  temperature: '', weight: '', bodyFat: '', oxygenSat: '',
  note: '',
});

// ── Main Component ────────────────────────────────────────────

export default function HealthPage() {
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [stats, setStats] = useState<HealthStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<MetricKey>('bp');
  const [days, setDays] = useState(30);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormData>(defaultForm());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showPdfExport, setShowPdfExport] = useState(false);
  const [activeGuideId, setActiveGuideId] = useState<HealthGuideId>('bp-inter-arm');
  const [showGuides, setShowGuides] = useState(true);

  // 身分與公用終端模式
  const [isTerminal, setIsTerminal] = useState(false);
  const [terminalName, setTerminalName] = useState('');
  const [targetMemberId, setTargetMemberId] = useState('');

  // 查看對象（空字串 = 自己；公用終端時為所選家人 ID）
  const [viewingUserId, setViewingUserId] = useState('');
  const isViewingOther = viewingUserId !== '';

  // 分享
  const [familyVisible, setFamilyVisible] = useState(true);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [sharedTo, setSharedTo] = useState<ShareUser[]>([]);
  const [sharedFrom, setSharedFrom] = useState<ShareUser[]>([]);
  const [familyViewableMembers, setFamilyViewableMembers] = useState<ShareUser[]>([]);
  const [allUsers, setAllUsers] = useState<ShareUser[]>([]);
  const [shareUserId, setShareUserId] = useState('');

  // ── Fetch ──────────────────────────────────────────────────

  const fetchRecords = useCallback(async () => {
    try {
      const userParam = viewingUserId ? `&userId=${viewingUserId}` : '';
      const res = await fetch(`/api/health/records?days=${days}${userParam}`);
      if (res.ok) {
        const data = await res.json();
        setRecords(data.records || []);
      }
    } catch { /* ignore */ }
  }, [days, viewingUserId]);

  const fetchStats = useCallback(async () => {
    try {
      const userParam = viewingUserId ? `&userId=${viewingUserId}` : '';
      const res = await fetch(`/api/health/stats?days=${days}${userParam}`);
      if (res.ok) {
        const data = await res.json();
        // API 回傳 { stats: {...}, anomalies: {...} }，合併成 UI 需要的 HealthStats 結構
        const s = data.stats || {};
        setStats({
          bp: s.bp || { avg_sys: 0, avg_dia: 0, max_sys: 0, max_dia: 0, min_sys: 0, min_dia: 0, avg_pp: null, max_pp: null, min_pp: null, count: 0 },
          heartRate: s.heartRate || { avg: 0, max: 0, min: 0, count: 0 },
          bloodSugar: s.bloodSugar || { avg: 0, max: 0, min: 0, count: 0 },
          weight: s.weight || { avg: 0, max: 0, min: 0, count: 0 },
          temperature: s.temperature || { avg: 0, max: 0, min: 0, count: 0 },
          oxygenSat: s.oxygenSat || { avg: 0, max: 0, min: 0, count: 0 },
          anomalies: data.anomalies || { highBp: 0, highPulsePressure: 0, lowPulsePressure: 0, lowHr: 0, highHr: 0, highSugar: 0, fever: 0, lowOxygen: 0 },
        });
      }
    } catch { /* ignore */ }
  }, [days, viewingUserId]);

  const fetchShares = useCallback(async () => {
    try {
      const res = await fetch('/api/health/share');
      if (res.ok) {
        const data = await res.json();
        setFamilyVisible(data.familyVisible !== false);
        const fvList = (data.familyViewableMembers || []) as ShareUser[];
        setFamilyViewableMembers(fvList);
        // API 回傳 sharedTo: [{ id, viewer: { id, displayName, avatarUrl } }]
        // 轉換成 UI 需要的 [{ id, displayName, avatarUrl }] 格式
        setSharedTo(
          (data.sharedTo || []).map((s: Record<string, Record<string, unknown>>) => ({
            id: s.viewer?.id as string,
            displayName: s.viewer?.displayName as string,
            avatarUrl: s.viewer?.avatarUrl as string | null,
          }))
        );
        const sfList = (data.sharedFrom || []).map((s: Record<string, Record<string, unknown>>) => ({
          id: s.owner?.id as string,
          displayName: s.owner?.displayName as string,
          avatarUrl: s.owner?.avatarUrl as string | null,
        }));
        setSharedFrom(sfList);
      }
    } catch { /* ignore */ }
  }, []);

  const fetchActorMode = useCallback(async () => {
    try {
      const res = await fetch('/api/me');
      if (res.ok) {
        const data = await res.json();
        if (data?.actorMode === 'terminal') {
          setIsTerminal(true);
          setTerminalName(data.terminal?.name || '家庭公用終端');
        }
      }
    } catch { /* ignore */ }
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/family/members');
      if (res.ok) {
        const data = await res.json();
        setAllUsers((data.members || []).map((u: Record<string, unknown>) => ({
          id: u.id as string,
          displayName: u.displayName as string,
          avatarUrl: u.avatarUrl as string | null,
        })));
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchActorMode(), fetchRecords(), fetchStats(), fetchShares(), fetchUsers()])
      .finally(() => setLoading(false));
  }, [fetchActorMode, fetchRecords, fetchStats, fetchShares, fetchUsers]);

  // 合併「對家人公開」與「個別授權給我」的成員名單（去重）
  const viewableMembers: ShareUser[] = (() => {
    const map = new Map<string, ShareUser>();
    for (const m of familyViewableMembers) map.set(m.id, m);
    for (const m of sharedFrom) map.set(m.id, m);
    return Array.from(map.values());
  })();

  // 公用終端模式載入後，預設選取第一位對家人公開的成員
  useEffect(() => {
    if (isTerminal && !viewingUserId && viewableMembers.length > 0) {
      setViewingUserId(viewableMembers[0].id);
    }
  }, [isTerminal, viewingUserId, viewableMembers]);

  // ── Handlers ───────────────────────────────────────────────

  const handleOpenAdd = () => {
    setForm(defaultForm());
    setEditingId(null);
    setTargetMemberId(viewingUserId || allUsers[0]?.id || viewableMembers[0]?.id || '');
    setError('');
    setShowModal(true);
  };

  const handleJumpToGuide = (guideId: HealthGuideId) => {
    setActiveGuideId(guideId);
    setShowGuides(true);
    document.getElementById('health-info')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleOpenEdit = (rec: HealthRecord) => {
    setForm({
      recordedAt: new Date(rec.recordedAt).toISOString().slice(0, 16),
      systolic: rec.systolic?.toString() || '',
      diastolic: rec.diastolic?.toString() || '',
      heartRate: rec.heartRate?.toString() || '',
      bloodSugar: rec.bloodSugar?.toString() || '',
      mealTiming: rec.mealTiming || '',
      temperature: rec.temperature?.toString() || '',
      weight: rec.weight?.toString() || '',
      bodyFat: rec.bodyFat?.toString() || '',
      oxygenSat: rec.oxygenSat?.toString() || '',
      note: rec.note || '',
    });
    setEditingId(rec.id);
    setError('');
    setShowModal(true);
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = {};
      if (isTerminal && !editingId) {
        if (!targetMemberId) {
          setError('請先選擇要量測的家庭成員');
          setSaving(false);
          return;
        }
        body.userId = targetMemberId;
      }
      // 將本地 datetime-local 值轉換為完整的 ISO 字串（含時區 offset）
      const localDate = new Date(form.recordedAt);
      body.recordedAt = localDate.toISOString();
      if (form.systolic) body.systolic = parseInt(form.systolic);
      if (form.diastolic) body.diastolic = parseInt(form.diastolic);
      if (form.heartRate) body.heartRate = parseInt(form.heartRate);
      if (form.bloodSugar) body.bloodSugar = parseFloat(form.bloodSugar);
      if (form.mealTiming) body.mealTiming = form.mealTiming;
      if (form.temperature) body.temperature = parseFloat(form.temperature);
      if (form.weight) body.weight = parseFloat(form.weight);
      if (form.bodyFat) body.bodyFat = parseFloat(form.bodyFat);
      if (form.oxygenSat) body.oxygenSat = parseFloat(form.oxygenSat);
      if (form.note) body.note = form.note;

      const url = editingId ? `/api/health/records/${editingId}` : '/api/health/records';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || '儲存失敗');
        return;
      }

      setShowModal(false);
      if (isTerminal && targetMemberId && viewableMembers.some((m) => m.id === targetMemberId)) {
        setViewingUserId(targetMemberId);
      }
      fetchRecords();
      fetchStats();
    } catch {
      setError('網路錯誤');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('確定刪除此筆記錄？')) return;
    try {
      const res = await fetch(`/api/health/records/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchRecords();
        fetchStats();
      }
    } catch { /* ignore */ }
  };

  const handleExportCSV = () => {
    const userParam = viewingUserId ? `&userId=${encodeURIComponent(viewingUserId)}` : '';
    window.open(`/api/health/export/csv?days=${days}${userParam}`, '_blank');
  };

  const handleToggleFamilyVisible = async (nextVisible: boolean) => {
    setSavingVisibility(true);
    try {
      const res = await fetch('/api/health/share', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ familyVisible: nextVisible }),
      });
      if (res.ok) {
        const data = await res.json();
        setFamilyVisible(Boolean(data.familyVisible));
      }
    } catch { /* ignore */ } finally {
      setSavingVisibility(false);
    }
  };

  const handleAddShare = async () => {
    if (!shareUserId) return;
    try {
      await fetch('/api/health/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ viewerId: shareUserId }),
      });
      setShareUserId('');
      fetchShares();
    } catch { /* ignore */ }
  };

  const handleRemoveShare = async (viewerId: string) => {
    try {
      await fetch('/api/health/share', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ viewerId }),
      });
      fetchShares();
    } catch { /* ignore */ }
  };

  // ── Chart Data（同日多筆量測取均值） ────────────────────────

  const chartData = (() => {
    const sorted = records
      .toSorted((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

    // 按日期分組
    const dayMap = new Map<string, typeof records>();
    for (const r of sorted) {
      const dateKey = new Date(r.recordedAt).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' });
      if (!dayMap.has(dateKey)) dayMap.set(dateKey, []);
      dayMap.get(dateKey)!.push(r);
    }

    // 各日取平均
    return Array.from(dayMap.entries()).map(([date, recs]) => {
      const avg = (values: (number | null)[]) => {
        const valid = values.filter((v): v is number => v != null);
        return valid.length > 0 ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length * 10) / 10 : null;
      };

      const count = recs.length;
      return {
        date,
        fullDate: count > 1 ? `${date}（${count} 筆平均）` : new Date(recs[0].recordedAt).toLocaleString('zh-TW'),
        systolic: avg(recs.map(r => r.systolic)),
        diastolic: avg(recs.map(r => r.diastolic)),
        pulsePressure: avg(recs.map(r => calcPulsePressure(r.systolic, r.diastolic))),
        heartRate: avg(recs.map(r => r.heartRate)),
        bloodSugar: avg(recs.map(r => r.bloodSugar)),
        mealTiming: recs[0].mealTiming,
        temperature: avg(recs.map(r => r.temperature)),
        weight: avg(recs.map(r => r.weight)),
        bodyFat: avg(recs.map(r => r.bodyFat)),
        oxygenSat: avg(recs.map(r => r.oxygenSat)),
        count,
      };
    });
  })();

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  };

  // ── Render ─────────────────────────────────────────────────

  if (loading) {
    return <div className={styles.container}><div className={styles.loading}>載入中...</div></div>;
  }

  const info = METRIC_INFO[activeTab];
  const InfoIcon = info.icon;

  return (
    <div className={styles.container}>
      {/* Header */}
      {!isTerminal && (
        <Link href="/profile" className={styles.backLink}>
          <ArrowLeft size={16} /> 個人檔案
        </Link>
      )}
      <div className={styles.header}>
        <h1 className={styles.pageTitle}>
          <Heart size={28} />
          健康記錄
          <HelpGuide content={healthHelp} />
        </h1>
        <p className={styles.pageSubtitle}>追蹤您的健康數據，掌握身體狀況</p>
      </div>

      {isTerminal && (
        <div className={styles.terminalBanner}>
          🏠 目前為家庭公用終端「<strong>{terminalName}</strong>」模式 · 點選「新增量測」選擇成員頭像即可登記血壓（修改／刪除需以個人帳號登入）
        </div>
      )}

      {/* 查看對象切換（個人有可看成員，或公用終端時顯示）*/}
      {(viewableMembers.length > 0 || isTerminal) && (
        <div className={styles.viewerSelector}>
          {!isTerminal && (
            <button
              type="button"
              className={`${styles.viewerBtn} ${!isViewingOther ? styles.viewerBtnActive : ''}`}
              onClick={() => setViewingUserId('')}
            >
              👤 我的記錄
            </button>
          )}
          {viewableMembers.map((u) => (
            <button
              key={u.id}
              type="button"
              className={`${styles.viewerBtn} ${viewingUserId === u.id ? styles.viewerBtnActive : ''}`}
              onClick={() => setViewingUserId(u.id)}
            >
              <Avatar avatarUrl={u.avatarUrl} name={u.displayName} size="sm" />
              {u.displayName}
            </button>
          ))}
        </div>
      )}

      {/* 查看他人時的提示 */}
      {isViewingOther && (
        <div className={styles.viewingBanner}>
          👁️ 正在查看 <strong>{viewableMembers.find(u => u.id === viewingUserId)?.displayName || '家庭成員'}</strong> 的健康記錄
          {isTerminal ? '（新增請點右上角「+ 新增量測」）' : '（唯讀，僅本人可修改／刪除）'}
        </div>
      )}

      {/* Controls */}
      <div className={styles.controls}>
        <div className={styles.tabRow}>
          {(Object.entries(METRIC_INFO) as [MetricKey, typeof METRIC_INFO[MetricKey]][]).map(([key, m]) => {
            const Icon = m.icon;
            return (
              <button
                key={key}
                type="button"
                className={`${styles.tabBtn} ${activeTab === key ? styles.tabBtnActive : ''}`}
                onClick={() => setActiveTab(key)}
              >
                <Icon size={14} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                {m.label}
              </button>
            );
          })}
        </div>
        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.exportBtn}
            onClick={() => handleJumpToGuide(activeTab === 'bp' ? 'bp-inter-arm' : 'other-vitals')}
          >
            <BookOpen size={14} /> 健康資訊
          </button>
          <button type="button" className={styles.exportBtn} onClick={handleExportCSV}>
            <Download size={14} /> CSV
          </button>
          <button type="button" className={styles.exportBtn} onClick={() => setShowPdfExport(true)}>
            <FileText size={14} /> PDF
          </button>
          {(!isViewingOther || isTerminal) && (
            <button type="button" className={styles.addBtn} onClick={handleOpenAdd}>
              <Plus size={16} /> 新增量測
            </button>
          )}
        </div>
      </div>

      {/* Period */}
      <div className={styles.periodRow}>
        {PERIOD_OPTIONS.map((p) => (
          <button
            key={p.value}
            type="button"
            className={`${styles.periodBtn} ${days === p.value ? styles.periodBtnActive : ''}`}
            onClick={() => setDays(p.value)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Chart */}
      <div className={styles.chartCard}>
        <div className={styles.chartTitle}>
          <InfoIcon size={18} style={{ color: info.color }} />
          {info.label}趨勢
          <span className={styles.normalRange}>正常：{info.normalRange}</span>
          {activeTab === 'bp' && (
            <button
              type="button"
              className={styles.guideLinkChip}
              onClick={() => handleJumpToGuide('bp-inter-arm')}
            >
              <BookOpen size={12} /> 左右手血壓差 &amp; 722 量測須知
            </button>
          )}
        </div>
        <p className={styles.chartDesc}>{info.desc}</p>
        <HealthCharts activeTab={activeTab} chartData={chartData} />
      </div>

      {/* Stats */}
      {stats && (
        <div className={styles.statsGrid}>
          {activeTab === 'bp' && stats.bp.count > 0 && (<>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>平均血壓</div>
              <div className={`${styles.statValue} ${stats.bp.avg_sys >= 140 ? styles.statWarning : ''}`}>
                {Math.round(stats.bp.avg_sys)}/{Math.round(stats.bp.avg_dia)}
              </div>
              <div className={styles.statUnit}>mmHg</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最高</div>
              <div className={styles.statValue}>{stats.bp.max_sys}/{stats.bp.max_dia}</div>
              <div className={styles.statUnit}>mmHg</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最低</div>
              <div className={styles.statValue}>{stats.bp.min_sys}/{stats.bp.min_dia}</div>
              <div className={styles.statUnit}>mmHg</div>
            </div>
            {stats.bp.avg_pp != null && (
              <div className={styles.statCard}>
                <div className={styles.statLabel}>平均脈壓差</div>
                <div className={`${styles.statValue} ${getPulsePressureInfo(stats.bp.avg_pp).isAbnormal ? styles.statWarning : ''}`}>
                  {Math.round(stats.bp.avg_pp)}
                </div>
                <div className={styles.statUnit}>
                  mmHg{stats.bp.min_pp != null && stats.bp.max_pp != null ? `（${stats.bp.min_pp}–${stats.bp.max_pp}）` : ''}
                </div>
              </div>
            )}
            <div className={styles.statCard}>
              <div className={styles.statLabel}>量測次數</div>
              <div className={styles.statValue}>{stats.bp.count}</div>
              <div className={styles.statUnit}>次</div>
            </div>
          </>)}
          {activeTab === 'hr' && stats.heartRate.count > 0 && (<>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>平均心率</div>
              <div className={styles.statValue}>{Math.round(stats.heartRate.avg)}</div>
              <div className={styles.statUnit}>bpm</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最高</div>
              <div className={styles.statValue}>{stats.heartRate.max}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最低</div>
              <div className={styles.statValue}>{stats.heartRate.min}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>量測次數</div>
              <div className={styles.statValue}>{stats.heartRate.count}</div>
            </div>
          </>)}
          {activeTab === 'sugar' && stats.bloodSugar.count > 0 && (<>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>平均血糖</div>
              <div className={styles.statValue}>{Math.round(stats.bloodSugar.avg)}</div>
              <div className={styles.statUnit}>mg/dL</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最高</div>
              <div className={styles.statValue}>{stats.bloodSugar.max}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最低</div>
              <div className={styles.statValue}>{stats.bloodSugar.min}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>量測次數</div>
              <div className={styles.statValue}>{stats.bloodSugar.count}</div>
            </div>
          </>)}
          {activeTab === 'weight' && stats.weight.count > 0 && (<>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>平均體重</div>
              <div className={styles.statValue}>{stats.weight.avg.toFixed(1)}</div>
              <div className={styles.statUnit}>kg</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最高</div>
              <div className={styles.statValue}>{stats.weight.max}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最低</div>
              <div className={styles.statValue}>{stats.weight.min}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>量測次數</div>
              <div className={styles.statValue}>{stats.weight.count}</div>
            </div>
          </>)}
          {activeTab === 'temp' && stats.temperature.count > 0 && (<>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>平均體溫</div>
              <div className={styles.statValue}>{stats.temperature.avg.toFixed(1)}</div>
              <div className={styles.statUnit}>°C</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最高</div>
              <div className={styles.statValue}>{stats.temperature.max}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最低</div>
              <div className={styles.statValue}>{stats.temperature.min}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>量測次數</div>
              <div className={styles.statValue}>{stats.temperature.count}</div>
            </div>
          </>)}
          {activeTab === 'oxygen' && stats.oxygenSat.count > 0 && (<>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>平均血氧</div>
              <div className={styles.statValue}>{stats.oxygenSat.avg.toFixed(1)}</div>
              <div className={styles.statUnit}>%</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最高</div>
              <div className={styles.statValue}>{stats.oxygenSat.max}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>最低</div>
              <div className={styles.statValue}>{stats.oxygenSat.min}</div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>量測次數</div>
              <div className={styles.statValue}>{stats.oxygenSat.count}</div>
            </div>
          </>)}
        </div>
      )}

      {/* Anomaly Warnings */}
      {stats && stats.anomalies && (
        (() => {
          const a = stats.anomalies;
          const warnings = [];
          if (a.highBp > 0) warnings.push(`⚠️ ${a.highBp} 次高血壓`);
          if (a.highPulsePressure > 0) warnings.push(`⚠️ ${a.highPulsePressure} 次脈壓差過大 (>60)`);
          if (a.lowPulsePressure > 0) warnings.push(`⚠️ ${a.lowPulsePressure} 次脈壓差過小 (<30)`);
          if (a.highHr > 0) warnings.push(`⚠️ ${a.highHr} 次心率偏高`);
          if (a.lowHr > 0) warnings.push(`⚠️ ${a.lowHr} 次心率偏低`);
          if (a.highSugar > 0) warnings.push(`⚠️ ${a.highSugar} 次血糖偏高`);
          if (a.fever > 0) warnings.push(`⚠️ ${a.fever} 次發燒`);
          if (a.lowOxygen > 0) warnings.push(`⚠️ ${a.lowOxygen} 次血氧偏低`);
          if (warnings.length === 0) return null;
          return (
            <div className={styles.chartCard} style={{ borderColor: '#e53935' }}>
              <div className={styles.chartTitle} style={{ color: '#e53935' }}>
                ⚠️ 異常值提醒（最近 {days} 天）
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {warnings.map((w, i) => (
                  <span key={i} className={`${styles.recordBadge} ${styles.badgeBp} ${styles.badgeWarning}`}>
                    {w}
                  </span>
                ))}
              </div>
            </div>
          );
        })()
      )}

      {/* Records List */}
      <div className={styles.recordsCard}>
        <div className={styles.recordsHeader}>
          <span className={styles.recordsTitle}>量測記錄</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
            共 {records.length} 筆
          </span>
        </div>
        {records.length === 0 ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}><Heart size={48} /></div>
            <div className={styles.emptyText}>{isViewingOther ? '對方尚無健康記錄' : '尚無健康記錄'}</div>
            {(!isViewingOther || isTerminal) && (
              <button type="button" className={styles.addBtn} onClick={handleOpenAdd}>
                <Plus size={16} /> 新增第一筆量測
              </button>
            )}
          </div>
        ) : (
          (() => {
            // 按日分組，增加日分隔線和當日摘要
            let lastDateLabel = '';
            return records.map((rec, idx) => {
              const dateLabel = new Date(rec.recordedAt).toLocaleDateString('zh-TW', {
                year: 'numeric', month: 'long', day: 'numeric',
                weekday: 'short',
              });
              const showDaySep = dateLabel !== lastDateLabel;
              lastDateLabel = dateLabel;

              // 計算當日摘要（僅在日分隔線時計算）
              let daySummary: React.ReactNode = null;
              if (showDaySep) {
                const dayKey = new Date(rec.recordedAt).toDateString();
                const dayRecs = records.filter(r => new Date(r.recordedAt).toDateString() === dayKey);
                if (dayRecs.length > 1) {
                  const avgField = (vals: (number | null)[]) => {
                    const v = vals.filter((x): x is number => x != null);
                    return v.length > 0 ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
                  };
                  const avgSys = avgField(dayRecs.map(r => r.systolic));
                  const avgDia = avgField(dayRecs.map(r => r.diastolic));
                  const avgPp = avgField(dayRecs.map(r => calcPulsePressure(r.systolic, r.diastolic)));
                  const avgHr = avgField(dayRecs.map(r => r.heartRate));
                  const parts: string[] = [];
                  if (avgSys != null && avgDia != null) parts.push(`血壓均值 ${avgSys}/${avgDia}`);
                  if (avgPp != null) parts.push(`脈壓均值 ${avgPp}`);
                  if (avgHr != null) parts.push(`心率均值 ${avgHr}`);
                  if (parts.length > 0) {
                    daySummary = (
                      <div className={styles.daySummary}>
                        📊 {dayRecs.length} 筆量測 · {parts.join(' · ')}
                      </div>
                    );
                  }
                }
              }

              return (
                <div key={rec.id}>
                  {showDaySep && (
                    <div className={styles.dateSeparator}>
                      <span className={styles.dateSepLabel}>{dateLabel}</span>
                      {daySummary}
                    </div>
                  )}
                  <div className={styles.recordItem}>
              <span className={styles.recordDate}>{formatDate(rec.recordedAt)}</span>
              <div className={styles.recordValues}>
                {rec.systolic != null && (
                  <>
                    <span className={`${styles.recordBadge} ${styles.badgeBp} ${rec.systolic >= 140 || (rec.diastolic ?? 0) >= 90 ? styles.badgeWarning : ''}`}>
                      🫀 {rec.systolic}/{rec.diastolic}
                    </span>
                    {(() => {
                      const pp = calcPulsePressure(rec.systolic, rec.diastolic);
                      if (pp == null) return null;
                      const ppInfo = getPulsePressureInfo(pp);
                      return (
                        <span
                          className={`${styles.recordBadge} ${styles.badgePp} ${ppInfo.isAbnormal ? styles.badgeWarning : ''}`}
                          title={`脈壓差（收縮壓 − 舒張壓）：${ppInfo.label}`}
                        >
                          脈壓 {pp}{ppInfo.isAbnormal ? ` (${ppInfo.shortLabel})` : ''}
                        </span>
                      );
                    })()}
                  </>
                )}
                {rec.heartRate != null && (
                  <span className={`${styles.recordBadge} ${styles.badgeHr} ${rec.heartRate > 100 || rec.heartRate < 50 ? styles.badgeWarning : ''}`}>
                    💓 {rec.heartRate}
                  </span>
                )}
                {rec.bloodSugar != null && (
                  <span className={`${styles.recordBadge} ${styles.badgeSugar}`}>
                    🩸 {rec.bloodSugar} {rec.mealTiming ? `(${MEAL_LABELS[rec.mealTiming] || rec.mealTiming})` : ''}
                  </span>
                )}
                {rec.weight != null && (
                  <span className={`${styles.recordBadge} ${styles.badgeWeight}`}>
                    ⚖️ {rec.weight}kg{rec.bodyFat ? ` / ${rec.bodyFat}%` : ''}
                  </span>
                )}
                {rec.temperature != null && (
                  <span className={`${styles.recordBadge} ${styles.badgeTemp} ${rec.temperature >= 37.5 ? styles.badgeWarning : ''}`}>
                    🌡️ {rec.temperature}°C
                  </span>
                )}
                {rec.oxygenSat != null && (
                  <span className={`${styles.recordBadge} ${styles.badgeOxygen} ${rec.oxygenSat < 94 ? styles.badgeWarning : ''}`}>
                    💨 {rec.oxygenSat}%
                  </span>
                )}
              </div>
              {rec.note && <span className={styles.recordNote} title={rec.note}>📝 {rec.note}</span>}
              {!isViewingOther && !isTerminal && (
                <div className={styles.recordActions}>
                  <button type="button" className={styles.recordActionBtn} onClick={() => handleOpenEdit(rec)} title="編輯">
                    <Pencil size={14} />
                  </button>
                  <button type="button" className={`${styles.recordActionBtn} ${styles.recordActionBtnDanger}`}
                    onClick={() => handleDelete(rec.id)} title="刪除">
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </div>
                </div>
              );
            });
          })()
        )}
      </div>

      {/* Health Info / Education Section */}
      <section id="health-info" className={styles.guideCard} aria-label="健康資訊與量測須知">
        <div className={styles.guideHeader}>
          <div className={styles.guideHeaderTitle}>
            <BookOpen size={18} style={{ color: 'var(--color-primary)' }} />
            <span>健康資訊</span>
            <span className={styles.guideHeaderSub}>經醫學實證查核整理，供家人日常比對參考</span>
          </div>
          <button
            type="button"
            className={styles.guideToggleBtn}
            onClick={() => setShowGuides((prev) => !prev)}
            aria-expanded={showGuides}
          >
            {showGuides ? (
              <>收合 <ChevronUp size={15} /></>
            ) : (
              <>展開 <ChevronDown size={15} /></>
            )}
          </button>
        </div>

        {showGuides && (() => {
          const currentGuide = HEALTH_GUIDES.find((g) => g.id === activeGuideId) || HEALTH_GUIDES[0];
          return (
            <div className={styles.guideBody}>
              <div className={styles.guideTabRow}>
                {HEALTH_GUIDES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`${styles.guideTabBtn} ${currentGuide.id === g.id ? styles.guideTabBtnActive : ''}`}
                    onClick={() => setActiveGuideId(g.id)}
                  >
                    {g.tabLabel}
                  </button>
                ))}
              </div>

              <div className={styles.guideArticleHeader}>
                <h3 className={styles.guideArticleTitle}>{currentGuide.title}</h3>
                <p className={styles.guideArticleSubtitle}>{currentGuide.subtitle}</p>
                <div className={styles.guideMeta}>
                  <span>{currentGuide.updatedAt}</span>
                  <span>參考來源：{currentGuide.sources}</span>
                </div>
              </div>

              {currentGuide.factCheckNote && (
                <div className={styles.guideFactCheck}>
                  {currentGuide.factCheckNote}
                </div>
              )}

              {currentGuide.thresholds && currentGuide.thresholds.length > 0 && (
                <div className={styles.guideThresholdGrid}>
                  {currentGuide.thresholds.map((t) => {
                    const levelClass =
                      t.level === 'normal'
                        ? styles.guideLevelNormal
                        : t.level === 'caution'
                          ? styles.guideLevelCaution
                          : t.level === 'warning'
                            ? styles.guideLevelWarning
                            : styles.guideLevelDanger;
                    return (
                      <div key={t.range} className={`${styles.guideThresholdItem} ${levelClass}`}>
                        <div className={styles.guideThresholdRange}>{t.range}</div>
                        <div className={styles.guideThresholdDesc}>{t.meaning}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className={styles.guideSections}>
                {currentGuide.sections.map((sec) => (
                  <div key={sec.heading} className={styles.guideSection}>
                    <h4 className={styles.guideSectionTitle}>{sec.heading}</h4>
                    <ul className={styles.guideList}>
                      {sec.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {currentGuide.emergencyAlert && (
                <div className={styles.guideEmergency} role="alert">
                  <div className={styles.guideEmergencyTitle}>
                    <AlertTriangle size={16} />
                    {currentGuide.emergencyAlert.title}
                  </div>
                  <p className={styles.guideEmergencyBody}>{currentGuide.emergencyAlert.body}</p>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* Share Section — 只在個人登入且查看自己記錄時顯示 */}
      {!isViewingOther && !isTerminal && (
      <div className={styles.shareCard}>
        <div className={styles.shareTitle}>
          <Share2 size={18} /> 家人可見與資料共享
        </div>
        <label className={styles.familyVisibleToggle}>
          <input
            type="checkbox"
            checked={familyVisible}
            disabled={savingVisibility}
            onChange={(e) => handleToggleFamilyVisible(e.target.checked)}
          />
          <div>
            <strong>對全部家庭成員與家用健康站公開我的健康記錄（推薦開啟）</strong>
            <p className={styles.familyVisibleDesc}>
              開啟後，所有已登入的家人與家裡公用終端都能檢視您的血壓趨勢與異常提醒，方便彼此關心（僅限家人，不對外網公開；可隨時關閉改為只分享給下方指定成員）。
            </p>
          </div>
        </label>
        <p className={styles.chartDesc}>
          若您關閉上方「對全部家庭成員公開」，仍可在下方個別指定授權檢視的成員：
        </p>
        <div className={styles.shareList}>
          {sharedTo.length === 0 && (
            <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>尚未與任何人共享</p>
          )}
          {sharedTo.map((u) => (
            <div key={u.id} className={styles.shareItem}>
              <div className={styles.shareUser}>
                <Avatar avatarUrl={u.avatarUrl} name={u.displayName} size="sm" />
                <span className={styles.shareUserName}>{u.displayName}</span>
              </div>
              <button type="button" className={styles.shareRemoveBtn} onClick={() => handleRemoveShare(u.id)}>
                取消共享
              </button>
            </div>
          ))}
        </div>
        <div className={styles.shareAddRow}>
          <select className={styles.formSelect} value={shareUserId} onChange={(e) => setShareUserId(e.target.value)}>
            <option value="">選擇家人...</option>
            {allUsers
              .filter(u => !sharedTo.some(s => s.id === u.id))
              .map(u => (
                <option key={u.id} value={u.id}>{u.displayName}</option>
              ))}
          </select>
          <button type="button" className={styles.addBtn} onClick={handleAddShare} disabled={!shareUserId}>
            <Plus size={14} /> 新增
          </button>
        </div>

        {sharedFrom.length > 0 && (
          <>
            <div className={styles.shareTitle} style={{ marginTop: '16px' }}>
              👥 共享給我的成員
              <span style={{ fontSize: '0.6875rem', color: 'var(--color-text-secondary)', marginLeft: '8px', fontWeight: 400 }}>
                （點擊上方切換按鈕可查看對方數據）
              </span>
            </div>
            {sharedFrom.map((u) => (
              <div key={u.id} className={styles.shareItem}>
                <div className={styles.shareUser}>
                  <Avatar avatarUrl={u.avatarUrl} name={u.displayName} size="sm" />
                  <span className={styles.shareUserName}>{u.displayName}</span>
                </div>
                <button
                  type="button"
                  className={styles.exportBtn}
                  onClick={() => setViewingUserId(u.id)}
                  style={{ fontSize: '0.6875rem' }}
                >
                  👁️ 查看數據
                </button>
              </div>
            ))}
          </>
        )}
      </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <div className={styles.modalOverlay} onClick={() => setShowModal(false)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>{editingId ? '編輯量測' : '新增量測'}</h2>
              <button type="button" className={styles.modalClose} onClick={() => setShowModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className={styles.modalBody}>
              {error && (
                <div style={{ color: '#e53935', fontSize: '0.8125rem', marginBottom: '12px', padding: '8px', borderRadius: '8px', background: 'rgba(229,57,53,0.08)' }}>
                  {error}
                </div>
              )}

              {/* 公用終端模式：選擇量測的家庭成員 */}
              {isTerminal && !editingId && (
                <div className={styles.formSection}>
                  <div className={styles.formSectionTitle}>👤 誰要量測？（請點選家人頭像）</div>
                  <div className={styles.memberPickerGrid}>
                    {(allUsers.length > 0 ? allUsers : viewableMembers).map((u) => {
                      const active = targetMemberId === u.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          className={`${styles.memberPickerBtn} ${active ? styles.memberPickerBtnActive : ''}`}
                          onClick={() => setTargetMemberId(u.id)}
                        >
                          <Avatar avatarUrl={u.avatarUrl} name={u.displayName} size="sm" />
                          <span>{u.displayName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 量測時間 */}
              <div className={styles.formSection}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>量測時間</label>
                  <input
                    type="datetime-local"
                    className={styles.formInput}
                    value={form.recordedAt}
                    onChange={(e) => setForm({ ...form, recordedAt: e.target.value })}
                  />
                </div>
              </div>

              {/* 血壓 */}
              <div className={styles.formSection}>
                <div className={styles.formSectionTitle}>
                  <Heart size={16} style={{ color: '#e53935' }} /> 血壓
                </div>
                <div className={styles.formSectionDesc}>
                  收縮壓（高壓）與舒張壓（低壓），正常值約 120/80 mmHg；系統會自動計算脈壓差（正常 30–50 mmHg）。若量測左右手，可於備註註明「左手／右手」並固定以較高側追蹤。
                </div>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>收縮壓 (mmHg)</label>
                    <input type="number" className={styles.formInput} placeholder="120"
                      value={form.systolic} onChange={(e) => setForm({ ...form, systolic: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>舒張壓 (mmHg)</label>
                    <input type="number" className={styles.formInput} placeholder="80"
                      value={form.diastolic} onChange={(e) => setForm({ ...form, diastolic: e.target.value })} />
                  </div>
                </div>
                {form.systolic && form.diastolic && (() => {
                  const sys = Number(form.systolic);
                  const dia = Number(form.diastolic);
                  const pp = calcPulsePressure(sys, dia);
                  if (pp == null) return null;
                  if (pp <= 0) {
                    return (
                      <div className={`${styles.ppPreview} ${styles.ppPreviewWarning}`}>
                        <span>脈壓差：{pp} mmHg</span>
                        <span>⚠️ 收縮壓須大於舒張壓</span>
                      </div>
                    );
                  }
                  const ppInfo = getPulsePressureInfo(pp);
                  const toneClass = ppInfo.isAbnormal
                    ? styles.ppPreviewWarning
                    : ppInfo.status === 'borderline'
                      ? styles.ppPreviewBorderline
                      : styles.ppPreviewNormal;
                  return (
                    <div className={`${styles.ppPreview} ${toneClass}`}>
                      <span>自動計算脈壓差：<strong>{pp} mmHg</strong></span>
                      <span>{ppInfo.label}</span>
                    </div>
                  );
                })()}
              </div>

              {/* 心率 */}
              <div className={styles.formSection}>
                <div className={styles.formSectionTitle}>
                  <Activity size={16} style={{ color: '#ff9800' }} /> 心率
                </div>
                <div className={styles.formSectionDesc}>
                  每分鐘心跳次數，靜止正常範圍 60-100 bpm
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>心率 (bpm)</label>
                  <input type="number" className={styles.formInput} placeholder="72"
                    value={form.heartRate} onChange={(e) => setForm({ ...form, heartRate: e.target.value })} />
                </div>
              </div>

              {/* 血糖 */}
              <div className={styles.formSection}>
                <div className={styles.formSectionTitle}>
                  <Droplets size={16} style={{ color: '#9c27b0' }} /> 血糖
                </div>
                <div className={styles.formSectionDesc}>
                  空腹正常 70-100 mg/dL，飯後 2 小時 &lt; 140 mg/dL
                </div>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>血糖 (mg/dL)</label>
                    <input type="number" className={styles.formInput} placeholder="95"
                      value={form.bloodSugar} onChange={(e) => setForm({ ...form, bloodSugar: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>量測時段</label>
                    <div className={styles.mealTimingRow}>
                      {Object.entries(MEAL_LABELS).map(([key, label]) => (
                        <label key={key} className={styles.mealTimingOption}>
                          <input type="radio" name="mealTiming" value={key}
                            checked={form.mealTiming === key}
                            onChange={(e) => setForm({ ...form, mealTiming: e.target.value })} />
                          {label}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* 體重/體脂 */}
              <div className={styles.formSection}>
                <div className={styles.formSectionTitle}>
                  <Weight size={16} style={{ color: '#2196f3' }} /> 體重/體脂
                </div>
                <div className={styles.formSectionDesc}>
                  BMI = 體重(kg) ÷ 身高(m)²，正常範圍 18.5-24.9
                </div>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>體重 (kg)</label>
                    <input type="number" step="0.1" className={styles.formInput} placeholder="65.5"
                      value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>體脂率 (%)</label>
                    <input type="number" step="0.1" className={styles.formInput} placeholder="22.0"
                      value={form.bodyFat} onChange={(e) => setForm({ ...form, bodyFat: e.target.value })} />
                  </div>
                </div>
              </div>

              {/* 體溫 */}
              <div className={styles.formSection}>
                <div className={styles.formSectionTitle}>
                  <Thermometer size={16} style={{ color: '#ff5722' }} /> 體溫
                </div>
                <div className={styles.formSectionDesc}>
                  正常 36.1-37.2°C，超過 37.5°C 為發燒
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>體溫 (°C)</label>
                  <input type="number" step="0.1" className={styles.formInput} placeholder="36.5"
                    value={form.temperature} onChange={(e) => setForm({ ...form, temperature: e.target.value })} />
                </div>
              </div>

              {/* 血氧 */}
              <div className={styles.formSection}>
                <div className={styles.formSectionTitle}>
                  <Wind size={16} style={{ color: '#009688' }} /> 血氧
                </div>
                <div className={styles.formSectionDesc}>
                  正常 95-100%，低於 94% 偏低，低於 90% 需就醫
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>血氧 (%)</label>
                  <input type="number" step="0.1" className={styles.formInput} placeholder="98"
                    value={form.oxygenSat} onChange={(e) => setForm({ ...form, oxygenSat: e.target.value })} />
                </div>
              </div>

              {/* 備註 */}
              <div className={styles.formSection}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>備註（症狀、用藥等）</label>
                  <textarea className={styles.formTextarea} placeholder="例如：今天有頭暈、吃了降壓藥"
                    value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                </div>
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button type="button" className={styles.btnCancel} onClick={() => setShowModal(false)}>取消</button>
              <button type="button" className={styles.btnSave} onClick={handleSave} disabled={saving}>
                {saving ? '儲存中...' : '儲存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Export Modal */}
      {showPdfExport && (
        <PdfExport
          onClose={() => setShowPdfExport(false)}
          userId={viewingUserId || undefined}
        />
      )}
    </div>
  );
}
