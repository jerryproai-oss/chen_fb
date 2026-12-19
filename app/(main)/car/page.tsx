'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Car,
  BarChart3,
  ShieldCheck,
  Award,
  History,
  Settings,
  Calendar,
} from 'lucide-react';
import CarManagementPanel from '@/components/car/CarManagementPanel';
import styles from './page.module.css';

const EXTRA_CAR_LINKS = [
  { href: '/car/dashboard', label: '統計儀表板', icon: BarChart3 },
  { href: '/car/insurance', label: '保險紀錄', icon: ShieldCheck },
  { href: '/car/warranty', label: '保固紀錄', icon: Award },
  { href: '/car/history', label: '用車紀錄', icon: History },
  { href: '/car/settings', label: '分攤設定', icon: Settings },
] as const;

/**
 * 車輛管理中樞頁 (/car)
 * 提供家族用車快速預約、出車/還車、里程更新及各項車務子頁捷徑
 */
export default function CarPage() {
  const [isTerminal, setIsTerminal] = useState(false);

  useEffect(() => {
    fetch('/api/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.actorMode === 'terminal') setIsTerminal(true);
      })
      .catch(() => {});
  }, []);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.headerTop}>
          <div>
            <h1 className={styles.pageTitle}>
              <Car size={24} />
              車輛管理
            </h1>
            <p className={styles.pageSubtitle}>
              預約用車、加油保養、里程回報與車務費用統計
            </p>
          </div>
          <Link href="/calendar" className={styles.calendarLink}>
            <Calendar size={16} />
            檢視行事曆
          </Link>
        </div>

        {!isTerminal && (
          <nav className={styles.subLinks} aria-label="進階車務功能">
            {EXTRA_CAR_LINKS.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className={styles.subLink}>
                <Icon size={15} />
                {label}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <div className={styles.panelCard}>
        <CarManagementPanel dividerPosition="none" />
      </div>
    </div>
  );
}
