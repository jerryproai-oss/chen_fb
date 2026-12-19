'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home, BookOpen, Users, Calendar, PenSquare, UserCircle, Search, Bell, Car,
  Heart, Moon, LogIn,
} from 'lucide-react';
import FontScaleControl from '@/components/ui/FontScaleControl';
import styles from './TopNav.module.css';

const LINKS = [
  { href: '/bulletin', label: '首頁', icon: Home },
  { href: '/journal', label: '生活手札', icon: BookOpen },
  { href: '/family', label: '家庭動態', icon: Users },
  { href: '/calendar', label: '行事曆', icon: Calendar },
  { href: '/car', label: '車輛管理', icon: Car },
  { href: '/profile', label: '我的', icon: UserCircle },
] as const;

const TERMINAL_LINKS = [
  { href: '/health', label: '健康記錄', icon: Heart },
  { href: '/calendar', label: '行事曆', icon: Calendar },
  { href: '/car', label: '車輛管理', icon: Car },
  { href: '/contacts', label: '通訊錄', icon: Users },
  { href: '/almanac', label: '農民曆', icon: Moon },
] as const;

/**
 * 頂部導航列 — 桌機版
 */
export default function TopNav({
  actorMode = 'user',
  terminalName,
}: {
  actorMode?: 'user' | 'terminal';
  terminalName?: string;
}) {
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState<number>(0);

  // 定時（60秒）輪詢未讀通知數（公用終端不輪詢個人通知）
  useEffect(() => {
    if (actorMode === 'terminal') return;
    let isMounted = true;

    const fetchUnreadCount = async () => {
      try {
        const res = await fetch('/api/notifications/count');
        if (res.ok) {
          const data = await res.json();
          if (isMounted && typeof data.count === 'number') {
            setUnreadCount(data.count);
          }
        }
      } catch {
        // 忽略背景輪詢異常
      }
    };

    fetchUnreadCount();
    const interval = setInterval(fetchUnreadCount, 60000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [pathname, actorMode]);

  const navItems = actorMode === 'terminal' ? TERMINAL_LINKS : LINKS;

  return (
    <header className={styles.topNav} aria-label="頂部導航">
      <Link href={actorMode === 'terminal' ? '/health' : '/bulletin'} className={styles.brand}>
        拾日
      </Link>

      <nav>
        <ul className={styles.navLinks}>
          {navItems.map(({ href, label, icon: Icon }) => {
            const isActive = pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  className={`${styles.navLink} ${isActive ? styles.navLinkActive : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon size={18} />
                  {label}
                </Link>
              </li>
            );
          })}
          <li>
            <FontScaleControl />
          </li>
          {actorMode === 'terminal' ? (
            <>
              <li>
                <span
                  style={{
                    fontSize: '12px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background: 'rgba(90, 122, 90, 0.12)',
                    color: 'var(--color-primary)',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                  }}
                >
                  🏠 {terminalName || '家庭終端'}
                </span>
              </li>
              <li>
                <Link href="/login" className={styles.navLink}>
                  <LogIn size={16} />
                  個人登入
                </Link>
              </li>
            </>
          ) : (
            <>
              <li>
                <Link
                  href="/search"
                  className={`${styles.searchBtn} ${pathname.startsWith('/search') ? styles.searchBtnActive : ''}`}
                  aria-label="搜尋"
                  title="搜尋"
                >
                  <Search size={18} />
                </Link>
              </li>
              <li>
                <Link
                  href="/notifications"
                  className={`${styles.bellBtn} ${pathname.startsWith('/notifications') ? styles.bellBtnActive : ''}`}
                  aria-label={`通知${unreadCount > 0 ? ` (${unreadCount} 則未讀)` : ''}`}
                  title="通知"
                >
                  <Bell size={18} />
                  {unreadCount > 0 && (
                    <span className={styles.badge}>
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </Link>
              </li>
              <li>
                <Link href="/write" className={styles.writeBtn}>
                  <PenSquare size={18} />
                  寫手札
                </Link>
              </li>
            </>
          )}
        </ul>
      </nav>
    </header>
  );
}

