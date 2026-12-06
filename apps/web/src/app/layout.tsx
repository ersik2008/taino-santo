
import type { Metadata, Viewport } from "next";
import "./styles.css";
import "./privacy.css";
import { SoundProvider } from "@/components/background-music";
import { TelegramProvider } from "@/components/telegram-provider";

export const metadata: Metadata = {
  title: "Тайный Санта | Secret Santa",
  description: "Тайный обмен подарками для друзей, семьи и коллег.",
  icons: { icon: [
    { url: "/art/brand-gift-mark.svg", type: "image/svg+xml" },
    { url: "/icon.png", type: "image/png", sizes: "512x512" }
  ] }
};

export const viewport: Viewport = { themeColor: "#f7faff", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function Layout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="ru"><body><SoundProvider><TelegramProvider botUsername={process.env.TELEGRAM_BOT_USERNAME}>{children}</TelegramProvider></SoundProvider></body></html>;
}
