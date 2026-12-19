import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "拾日 · 家庭手札",
  description: "記錄家庭的每一天，珍藏生活中的美好時光。",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=parseInt(localStorage.getItem('shiri-font-scale'),10);if(!p||p<80||p>150){var s=localStorage.getItem('shiri-font-size');p=s==='small'?90:s==='large'?115:100}document.documentElement.style.fontSize=p+'%';var t=localStorage.getItem('shiri-theme');if(t&&['facebook','instagram','twitter','sakura','dark'].includes(t)){document.documentElement.setAttribute('data-theme',t)}}catch(e){}}())`,
          }}
        />
        {children}
      </body>
    </html>
  );
}
