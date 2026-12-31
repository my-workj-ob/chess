import type { Metadata } from "next";
import { MiraChessWorkbench } from "@/components/MiraChessWorkbench";

export const metadata: Metadata = {
  title: "Onlayn Shaxmat O'ynash — Do'stlar bilan Jonli Xonalar",
  description:
    "MiraChess'da past ping bilan jonli onlayn shaxmat o'ynang, 300 Elo reyting oling va Telegram orqali do'stingizni 1 bosishda o'yinga chaqiring.",
  alternates: { canonical: "https://mirachess.online/play" },
};

export default function PlayPage() {
  return <MiraChessWorkbench initialMode="play" />;
}
