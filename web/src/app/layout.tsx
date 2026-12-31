import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { TelegramBridge } from "@/components/TelegramBridge";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const SITE_URL = "https://mirachess.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "MiraChess — Bepul Shaxmat Tahlili, Shaxmat Murabbiyi va Onlayn O'yin | Chess.com & Lichess Muqobili",
    template: "%s | MiraChess",
  },
  description:
    "MiraChess — Stockfish 19 bilan bepul shaxmat tahlili, Chess.com va Lichess o'yinlarini 1 bosishda tekshirish, Shaxmat murabbiyi, o'z xatolaringizdan mashqlar va Telegram'da jonli shaxmat o'ynash platformasi.",
  keywords: [
    "MiraChess",
    "shaxmat",
    "onlayn shaxmat",
    "shaxmat tahlil",
    "bepul shaxmat tahlili",
    "Chess.com o'yinlarini bepul tahlil qilish",
    "Lichess tahlil",
    "Chess.com alternative",
    "Lichess alternative",
    "Stockfish 19",
    "shaxmat murabbiy",
    "shaxmat murabbiyi",
    "shaxmat mashqlar",
    "Telegram shaxmat bot",
    "mirachess.online",
    "free chess game review",
    "chess blunder trainer",
    "шахматы онлайн анализ",
  ],
  authors: [{ name: "MiraChess Team", url: SITE_URL }],
  creator: "MiraChess",
  publisher: "MiraChess",
  alternates: {
    canonical: SITE_URL,
  },
  icons: {
    icon: "/logo.jpg",
    apple: "/logo.jpg",
    shortcut: "/logo.jpg",
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "MiraChess",
    locale: "uz_UZ",
    alternateLocale: ["en_US", "ru_RU"],
    title: "MiraChess — Bepul Shaxmat Tahlili, Shaxmat Murabbiyi va Onlayn Shaxmat",
    description:
      "Chess.com va Lichess o'yinlaringizni Stockfish 19 bilan bepul tahlil qiling, Shaxmat murabbiyi yordamida zaif tomonlaringizni toping va xatolaringizdan mashqlar yarating.",
    images: [
      {
        url: "/logo.jpg",
        width: 1024,
        height: 1024,
        alt: "MiraChess Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "MiraChess — Free Chess Analysis, Personal Chess Coach & Live Play",
    description:
      "Analyze Chess.com & Lichess games for free with Stockfish 19, get Personal Chess Coach insights, train on your own blunders, and play live on Web & Telegram.",
    images: ["/logo.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  manifest: "/manifest.json",
  category: "games",
};

export const viewport: Viewport = {
  themeColor: "#0B0E13",
  width: "device-width",
  initialScale: 1,
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "MiraChess",
      alternateName: ["MiraChess Online", "MiraChess Shaxmat"],
      url: SITE_URL,
      inLanguage: ["uz", "en", "ru"],
    },
    {
      "@type": "SoftwareApplication",
      name: "MiraChess",
      applicationCategory: "GameApplication",
      operatingSystem: "Web, PWA, Telegram Mini App, Android, iOS",
      url: SITE_URL,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
      description:
        "Free Stockfish 19 chess analysis platform, Chess.com & Lichess game review alternative, Personal Chess Coach weakness radar, and interactive blunder trainer.",
      featureList: [
        "Free Stockfish 19 live chess analysis and full game review",
        "1-click Chess.com and Lichess game import and batch analysis",
        "Personal Chess Coach analysis across opening, middlegame, and endgame",
        "Interactive Personal Blunder Trainer built from your own games",
        "Low-latency live multiplayer chess rooms and Telegram Mini App",
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Chess.com va Lichess o'yinlarini MiraChess'da bepul tahlil qilish mumkinmi?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Ha. MiraChess'da Chess.com yoki Lichess foydalanuvchi nomingizni kiritib, oxirgi o'yinlaringizni Stockfish 19 yordamida bepul tahlil qilishingiz va Shaxmat murabbiyi hisobotingizni olishingiz mumkin.",
          },
        },
        {
          "@type": "Question",
          name: "MiraChess Chess.com va Lichess'dan nimasi bilan farq qiladi?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "MiraChess har bir yurishni tushunarli o'zbek va ingliz tilida izohlaydi, oxirgi 5-20 ta o'yiningiz asosida Shaxmat murabbiyi hisobotini tuzadi, aynan o'zingiz qilgan xatolardan interaktiv mashqlar yaratadi hamda Telegram ichida to'g'ridan-to'g'ri ishlaydi.",
          },
        },
      ],
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-[#0B0E13] text-[#E2E8F0]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
        <TelegramBridge />
        {children}
      </body>
    </html>
  );
}
