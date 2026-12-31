import type { Metadata } from "next";
import { MiraChessWorkbench } from "@/components/MiraChessWorkbench";

export const metadata: Metadata = {
  title: "Chess.com va Lichess O'yinlarini Bepul Yuklash va Tahlil Qilish",
  description:
    "Chess.com, Lichess, PGN yoki FEN formatidagi shaxmat o'yinlaringizni 1 bosishda MiraChess'ga yuklab Stockfish 19 bilan bepul tahlil qiling.",
  alternates: { canonical: "https://mirachess.online/import" },
};

export default function ImportPage() {
  return <MiraChessWorkbench initialMode="import" />;
}
