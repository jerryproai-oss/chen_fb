'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Link2,
  Upload,
  RefreshCw,
  Trash2,
  Check,
  Lock,
  Users,
  Calendar as CalendarIcon,
} from 'lucide-react';
import type { CalendarSubscriptionItem } from '@/lib/types';
import styles from './GoogleImportModal.module.css';

interface PreviewEventItem {
  uid: string;
  title: string;
  eventDate: string;
  endDate: string | null;
  eventTime: string | null;
  isAllDay: boolean;
  isRecurring: boolean;
}

const SUBSCRIPTION_COLORS = [
  '#D50000', // 番茄紅
  '#4285F4', // Google 藍
  '#0B8043', // 羅勒綠
  '#E67C73', // 珊瑚紅
  '#F4511E', // 橘柑橙
  '#8E24AA', // 葡萄紫
  '#009688', // 湖水綠
  '#F09300', // 芒果黃
  '#546E7A', // 鐵灰藍
];

function formatDateTimeShort(iso: string | null): string {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-TW', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function defaultFromDateStr(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().split('T')[0];
}

function defaultToDateStr(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().split('T')[0];
}

interface GoogleImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSynced: () => void;
}

export default function GoogleImportModal({ isOpen, onClose, onSynced }: GoogleImportModalProps) {
  const [activeTab, setActiveTab] = useState<'subscribe' | 'upload'>('subscribe');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // ── Tab 1: iCal 訂閱 ──
  const [subscriptions, setSubscriptions] = useState<CalendarSubscriptionItem[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subColor, setSubColor] = useState(SUBSCRIPTION_COLORS[0]);
  const [subShared, setSubShared] = useState(true);
  const [subCreating, setSubCreating] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  // ── Tab 2: 上傳 .ics 匯入 ──
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fromDate, setFromDate] = useState(defaultFromDateStr);
  const [toDate, setToDate] = useState(defaultToDateStr);
  const [importImportant, setImportImportant] = useState(false);
  const [previewInfo, setPreviewInfo] = useState<{
    calendarName: string | null;
    totalInFile: number;
    matchedCount: number;
    previewEvents: PreviewEventItem[];
  } | null>(null);
  const [importing, setImporting] = useState(false);

  const fetchSubscriptions = useCallback(async () => {
    setSubsLoading(true);
    try {
      const res = await fetch('/api/calendar/subscriptions');
      if (res.ok) {
        const data = await res.json();
        setSubscriptions(data.subscriptions || []);
      }
    } catch {
      // ignore
    } finally {
      setSubsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setError('');
      setMessage('');
      void fetchSubscriptions();
    }
  }, [isOpen, fetchSubscriptions]);

  if (!isOpen) return null;

  async function handleAddSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!subUrl.trim()) {
      setError('請貼上 Google 行事曆的 iCal 網址');
      return;
    }
    setSubCreating(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/calendar/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: subName.trim() || undefined,
          icsUrl: subUrl.trim(),
          color: subColor,
          isShared: subShared,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || '新增訂閱失敗');
      }
      setSubName('');
      setSubUrl('');
      setMessage(
        `已成功訂閱「${data.subscription?.name || 'Google 行事曆'}」，同步了 ${data.syncResult?.syncedCount ?? 0} 筆行程！`,
      );
      await fetchSubscriptions();
      onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : '新增訂閱失敗');
    } finally {
      setSubCreating(false);
    }
  }

  async function handleSyncNow(sub: CalendarSubscriptionItem) {
    setSyncingId(sub.id);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/calendar/subscriptions/${sub.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || '同步失敗');
      }
      const r = data.syncResult;
      setMessage(
        `「${sub.name}」同步完成：新增 ${r.created} 筆、更新 ${r.updated} 筆、移除 ${r.deleted} 筆（共 ${r.syncedCount} 筆）`,
      );
      await fetchSubscriptions();
      onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步失敗');
      await fetchSubscriptions();
    } finally {
      setSyncingId(null);
    }
  }

  async function handleToggleShared(sub: CalendarSubscriptionItem) {
    setError('');
    try {
      const res = await fetch(`/api/calendar/subscriptions/${sub.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isShared: !sub.isShared }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '更新共享設定失敗');
      }
      await fetchSubscriptions();
      onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新失敗');
    }
  }

  async function handleDeleteSub(sub: CalendarSubscriptionItem) {
    if (!confirm(`確定要移除「${sub.name}」嗎？\n這會一併移除由此訂閱同步過來的行程，不會影響您的 Google 原日曆。`)) {
      return;
    }
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/calendar/subscriptions/${sub.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '移除失敗');
      }
      setMessage(`已移除「${sub.name}」訂閱`);
      await fetchSubscriptions();
      onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除失敗');
    }
  }

  async function runIcsImport(mode: 'preview' | 'import') {
    if (!selectedFile) {
      setError('請先選擇 .ics 檔案');
      return;
    }
    setImporting(true);
    setError('');
    setMessage('');
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mode', mode);
      if (fromDate) fd.append('fromDate', fromDate);
      if (toDate) fd.append('toDate', toDate);
      fd.append('isImportant', importImportant ? 'true' : 'false');

      const res = await fetch('/api/calendar/import', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || '處理 .ics 檔案失敗');
      }

      if (mode === 'preview') {
        setPreviewInfo(data);
      } else {
        setMessage(
          `匯入完成！新增 ${data.imported} 筆行程${data.skipped > 0 ? `（略過 ${data.skipped} 筆已存在行程）` : ''}`,
        );
        setPreviewInfo(null);
        setSelectedFile(null);
        onSynced();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '匯入失敗');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="google-import-title">
        <div className={styles.header}>
          <h3 id="google-import-title" className={styles.title}>
            <CalendarIcon size={18} color="var(--color-primary)" />
            Google 行事曆分享／匯入
          </h3>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="關閉">
            <X size={20} />
          </button>
        </div>

        <div className={styles.tabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'subscribe'}
            className={`${styles.tab} ${activeTab === 'subscribe' ? styles.tabActive : ''}`}
            onClick={() => {
              setActiveTab('subscribe');
              setError('');
              setMessage('');
            }}
          >
            <Link2 size={15} /> Google iCal 訂閱同步
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upload'}
            className={`${styles.tab} ${activeTab === 'upload' ? styles.tabActive : ''}`}
            onClick={() => {
              setActiveTab('upload');
              setError('');
              setMessage('');
            }}
          >
            <Upload size={15} /> 上傳 .ics 檔一次匯入
          </button>
        </div>

        <div className={styles.body}>
          {error && <div className={styles.errorBox}>{error}</div>}
          {message && <div className={styles.successBox}>{message}</div>}

          {activeTab === 'subscribe' ? (
            <>
              <details className={styles.guideBox}>
                <summary className={styles.guideSummary}>
                  📖 如何取得 Google 行事曆「iCal 位址」？（點此展開教學）
                </summary>
                <ol className={styles.guideSteps}>
                  <li>用電腦或手機瀏覽器開啟桌面版 Google 行事曆（calendar.google.com）。</li>
                  <li>在左側找到想分享的日曆 → 點右側「⋮」→「設定和共用」。</li>
                  <li>滑到最下方「整合日曆」，複製 <strong>「iCal 格式的私密位址」</strong>（若該日曆已公開，也可複製公開位址）。</li>
                  <li>貼到下方即可單向同步至拾日（私密網址僅存於後端，其他家人看不到網址本身）。</li>
                </ol>
              </details>

              <form className={styles.formCard} onSubmit={handleAddSubscription}>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="sub-name">日曆名稱（選填，留空自動讀取）</label>
                    <input
                      id="sub-name"
                      type="text"
                      className={styles.input}
                      placeholder="例如：爸爸工作行程、學校行事曆"
                      value={subName}
                      onChange={(e) => setSubName(e.target.value)}
                      maxLength={60}
                    />
                  </div>
                  <div className={styles.formGroup}>
                    <span className={styles.label}>標示顏色</span>
                    <div className={styles.colorDots}>
                      {SUBSCRIPTION_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`${styles.colorDot} ${subColor === hex ? styles.colorDotActive : ''}`}
                          style={{ backgroundColor: hex }}
                          onClick={() => setSubColor(hex)}
                          aria-label={`選擇顏色 ${hex}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="sub-url">Google iCal 網址 *</label>
                  <input
                    id="sub-url"
                    type="url"
                    className={styles.input}
                    placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                    value={subUrl}
                    onChange={(e) => setSubUrl(e.target.value)}
                    required
                  />
                </div>

                <div className={styles.shareToggleRow}>
                  <label className={styles.checkboxLabel}>
                    <input
                      type="checkbox"
                      checked={subShared}
                      onChange={(e) => setSubShared(e.target.checked)}
                    />
                    分享給全家人看到（取消勾選則僅自己看得到此訂閱行程）
                  </label>

                  <button type="submit" className={styles.primaryBtn} disabled={subCreating}>
                    {subCreating ? (
                      <>
                        <RefreshCw size={14} className={styles.spinIcon} /> 驗證與同步中…
                      </>
                    ) : (
                      <>
                        <Check size={14} /> 加入並同步
                      </>
                    )}
                  </button>
                </div>
              </form>

              <div className={styles.sectionTitle}>已連結的行事曆（{subscriptions.length}）</div>

              {subsLoading ? (
                <div className={styles.emptyText}>載入訂閱列表…</div>
              ) : subscriptions.length === 0 ? (
                <div className={styles.emptyText}>尚未訂閱任何 Google 行事曆</div>
              ) : (
                <div className={styles.subList}>
                  {subscriptions.map((sub) => (
                    <div key={sub.id} className={styles.subItem}>
                      <div className={styles.subItemTop}>
                        <div className={styles.subNameWrap}>
                          <span className={styles.subColorDot} style={{ backgroundColor: sub.color }} />
                          <span>{sub.name}</span>
                          <span className={styles.subBadge}>
                            {sub.isShared ? (
                              <>
                                <Users size={11} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                                家庭共用
                              </>
                            ) : (
                              <>
                                <Lock size={11} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                                僅自己
                              </>
                            )}
                          </span>
                          {!sub.isOwner && <span className={styles.subBadge}>由 {sub.userName} 分享</span>}
                        </div>

                        {sub.isOwner && (
                          <div className={styles.subActions}>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => void handleSyncNow(sub)}
                              disabled={syncingId === sub.id}
                            >
                              <RefreshCw size={12} className={syncingId === sub.id ? styles.spinIcon : undefined} />
                              {syncingId === sub.id ? '同步中…' : '立即同步'}
                            </button>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => void handleToggleShared(sub)}
                              title="切換僅自己或全家人可見"
                            >
                              {sub.isShared ? '改為僅自己' : '改為分享家人'}
                            </button>
                            <button
                              type="button"
                              className={styles.dangerBtn}
                              onClick={() => void handleDeleteSub(sub)}
                              title="移除訂閱"
                            >
                              <Trash2 size={12} /> 移除
                            </button>
                          </div>
                        )}
                      </div>

                      <div className={styles.subMeta}>
                        <span>來源：{sub.maskedUrl}</span>
                        <span>行程數：{sub.lastEventCount} 筆</span>
                        <span>上次同步：{formatDateTimeShort(sub.lastSyncedAt)}</span>
                      </div>

                      {sub.lastSyncStatus === 'ERROR' && sub.lastSyncError && (
                        <div className={styles.errorBox}>同步異常：{sub.lastSyncError}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className={styles.guideBox}>
                從 Google 行事曆「設定 → 匯入及匯出 → 匯出」取得 <code>.ics</code> 檔案並解壓後上傳，即可轉成家庭行事曆的原生行程（匯入後可直接編輯、勾選需要用車；系統會自動依事件 UID 去重）。
              </div>

              <div className={styles.formCard}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="ics-file-input">選擇 .ics 檔案（最大 5 MB）</label>
                  <input
                    id="ics-file-input"
                    type="file"
                    accept=".ics,text/calendar"
                    className={styles.input}
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setSelectedFile(f);
                      setPreviewInfo(null);
                      setError('');
                      setMessage('');
                    }}
                  />
                </div>

                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="ics-from-date">匯入起始日（選填）</label>
                    <input
                      id="ics-from-date"
                      type="date"
                      className={styles.input}
                      value={fromDate}
                      onChange={(e) => {
                        setFromDate(e.target.value);
                        setPreviewInfo(null);
                      }}
                    />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.label} htmlFor="ics-to-date">匯入結束日（選填）</label>
                    <input
                      id="ics-to-date"
                      type="date"
                      className={styles.input}
                      value={toDate}
                      onChange={(e) => {
                        setToDate(e.target.value);
                        setPreviewInfo(null);
                      }}
                    />
                  </div>
                </div>

                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={importImportant}
                    onChange={(e) => setImportImportant(e.target.checked)}
                  />
                  匯入後將這批行程全部標記為 ⭐ 重要行程（同步顯示於公佈欄）
                </label>

                <div className={styles.shareToggleRow}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => void runIcsImport('preview')}
                    disabled={!selectedFile || importing}
                  >
                    🔍 預覽將匯入的行程
                  </button>

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => void runIcsImport('import')}
                    disabled={!selectedFile || importing}
                  >
                    <Upload size={14} />
                    {importing
                      ? '匯入中…'
                      : previewInfo
                        ? `確認匯入 (${previewInfo.matchedCount} 筆)`
                        : '直接匯入'}
                  </button>
                </div>
              </div>

              {previewInfo && (
                <div>
                  <div className={styles.sectionTitle} style={{ marginBottom: 6 }}>
                    預覽：{previewInfo.calendarName || '行事曆'}（檔案共 {previewInfo.totalInFile} 筆，符合日期區間 {previewInfo.matchedCount} 筆）
                  </div>
                  {previewInfo.previewEvents.length === 0 ? (
                    <div className={styles.emptyText}>所選區間沒有可匯入的行程</div>
                  ) : (
                    <div className={styles.previewList}>
                      {previewInfo.previewEvents.map((ev) => (
                        <div key={ev.uid} className={styles.previewItem}>
                          <span className={styles.previewTitle}>
                            {ev.isRecurring ? '🔁 ' : ''}
                            {ev.title}
                          </span>
                          <span className={styles.previewDate}>
                            {ev.eventDate}
                            {ev.endDate ? ` ~ ${ev.endDate}` : ''}
                            {ev.isAllDay ? ' 全天' : ev.eventTime ? ` ${ev.eventTime}` : ''}
                          </span>
                        </div>
                      ))}
                      {previewInfo.matchedCount > 20 && (
                        <div className={styles.emptyText}>
                          … 僅顯示前 20 筆，確認匯入時將匯入全部 {previewInfo.matchedCount} 筆
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
