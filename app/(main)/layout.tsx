import { redirect } from 'next/navigation';
import { getCurrentActor } from '@/lib/auth/middleware';
import TopNav from '@/components/nav/TopNav';
import MobileToolbar from '@/components/nav/MobileToolbar';
import BottomNav from '@/components/nav/BottomNav';
import FloatingButton from '@/components/ui/FloatingButton';

/**
 * 主要頁面 layout — 支援個人登入或已授權家庭公用終端
 */
export default async function MainLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const actor = await getCurrentActor();

  if (!actor) {
    redirect('/login');
  }

  const actorMode = actor.kind;
  const terminalName = actor.kind === 'terminal' ? actor.terminal.name : undefined;

  return (
    <>
      <TopNav actorMode={actorMode} terminalName={terminalName} />
      <MobileToolbar actorMode={actorMode} terminalName={terminalName} />
      <main
        className="mainContent"
        style={{ minHeight: '100vh' }}
      >
        {children}
      </main>
      {actorMode === 'user' && <FloatingButton />}
      <BottomNav actorMode={actorMode} />
    </>
  );
}
