'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Monitor, CheckCircle2, AlertCircle } from 'lucide-react';
import styles from './page.module.css';

function PairContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const code = searchParams.get('code') || '';

  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState('');
  const [doneName, setDoneName] = useState('');

  const handleConfirm = async () => {
    if (!code) {
      setError('網址缺少配對碼，請重新複製管理員提供的完整連結。');
      return;
    }

    setPairing(true);
    setError('');

    try {
      const res = await fetch('/api/terminal/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || '配對失敗，請聯繫管理員重新產生連結。');
        return;
      }

      setDoneName(data.terminal?.name || '家庭公用終端');
      setTimeout(() => {
        router.push('/health');
        router.refresh();
      }, 900);
    } catch {
      setError('無法連線至伺服器，請稍後再試');
    } finally {
      setPairing(false);
    }
  };

  return (
    <main className={styles.container}>
      <div className={styles.card}>
        <div className={styles.iconWrap}>
          <Monitor size={28} />
        </div>
        <h1 className={styles.title}>綁定家庭公用終端</h1>
        <p className={styles.desc}>
          綁定後，這台家用電腦或平板可免輸入個人帳號密碼，直接使用：
          <strong>健康記錄（量測血壓）、行事曆、預約車輛、家族通訊錄、農民曆</strong>。
        </p>

        {error && (
          <div className={styles.errorBox} role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {doneName ? (
          <div className={styles.successBox}>
            <CheckCircle2 size={20} />
            <div>
              <strong>已完成綁定「{doneName}」</strong>
              <p>正在前往健康記錄頁面…</p>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleConfirm}
            disabled={pairing || !code}
          >
            {pairing ? '綁定中…' : '確認將此裝置設為家庭公用終端'}
          </button>
        )}

        {!code && !doneName && (
          <p className={styles.hint}>
            找不到配對碼。請由家庭管理員於「我的 → 家庭管理」產生綁定連結後再開啟。
          </p>
        )}

        <Link href="/login" className={styles.loginLink}>
          改用個人帳號密碼登入 →
        </Link>
      </div>
    </main>
  );
}

export default function TerminalPairPage() {
  return (
    <Suspense fallback={<div className={styles.container}>載入中…</div>}>
      <PairContent />
    </Suspense>
  );
}
