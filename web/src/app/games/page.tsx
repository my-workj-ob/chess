import type { Metadata } from "next";
import { MiraChessWorkbench } from "@/components/MiraChessWorkbench";

export const metadata: Metadata = {
  title: "Shaxsiy Shaxmat O'yinlar Kutubxonasi",
  description:
    "Barcha saqlangan shaxmat partiyalaringiz, variantlaringiz, Chess.com va Lichess tarixingiz bitta joyda.",
  alternates: { canonical: "https://mirachess.online/games" },
};

export default function GamesPage() {
  return <MiraChessWorkbench initialMode="library" />;
}
