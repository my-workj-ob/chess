import type { Metadata } from "next";
import { MiraChessWorkbench } from "@/components/MiraChessWorkbench";

export const metadata: Metadata = {
  title: "Bepul Shaxmat Tahlili (Stockfish 19) — Chess.com & Lichess Muqobili",
  description:
    "Shaxmat partiyalaringizni Stockfish 19 bilan real vaqtda bepul tahlil qiling: aniqlik foizi, qo'pol xatolar, eng kuchli yurishlar va o'zbekcha murabbiy izohlari.",
  alternates: { canonical: "https://mirachess.online/analyze" },
};

export default function AnalyzePage() {
  return <MiraChessWorkbench initialMode="analyze" />;
}
