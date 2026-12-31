import type { Metadata } from "next";
import { MiraChessWorkbench } from "@/components/MiraChessWorkbench";

export const metadata: Metadata = {
  title: "Tariflar va Bepul Shaxmat Tahlili — MiraChess",
  description:
    "MiraChess tariflari: bepul Stockfish 19 tahlili, Chess.com va Lichess o'yinlarini tahlil qilish, Shaxsiy Shaxmat DNK va murabbiylar uchun imkoniyatlar.",
  alternates: { canonical: "https://mirachess.online/pricing" },
};

export default function PricingPage() {
  return <MiraChessWorkbench initialMode="pricing" />;
}
