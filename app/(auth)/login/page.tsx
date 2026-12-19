import Link from "next/link";
import { cookies } from "next/headers";
import { LoginForm } from "@/components/login-form";
import { TERMINAL_COOKIE_NAME, validateTerminal } from "@/lib/auth/terminal";
import styles from "./login.module.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "登入 · 拾日",
};

/**
 * 登入頁面 — Server Component
 *
 * 若瀏覽器已持有有效的家庭公用終端授權（shiri_terminal），
 * 直接顯示「免帳密進入家用模式」快速入口，同時保留個人帳密登入表單。
 */
export default async function LoginPage() {
  const cookieStore = await cookies();
  const terminalToken = cookieStore.get(TERMINAL_COOKIE_NAME)?.value;
  const terminal = terminalToken ? await validateTerminal(terminalToken) : null;

  return (
    <main className={styles.container}>
      <div className={styles.card}>
        <div className={styles.header}>
          <h1 className={styles.title}>拾日</h1>
          <p className={styles.subtitle}>家庭手札</p>
        </div>

        {terminal && (
          <div className={styles.terminalBox}>
            <div className={styles.terminalBadge}>
              🏠 已綁定家庭公用終端：{terminal.name}
            </div>
            <p className={styles.terminalHint}>
              這台裝置已授權，無須輸入帳號密碼即可直接使用：
            </p>
            <Link href="/health" className={styles.terminalPrimaryBtn}>
              免帳密直接進入（健康記錄）→
            </Link>
            <div className={styles.terminalSubLinks}>
              <Link href="/calendar">行事曆</Link>
              <Link href="/car">預約車輛</Link>
              <Link href="/contacts">通訊錄</Link>
              <Link href="/almanac">農民曆</Link>
            </div>
            <div className={styles.terminalDivider}>
              <span>或改用個人帳號密碼登入</span>
            </div>
          </div>
        )}

        <LoginForm />
      </div>
    </main>
  );
}
