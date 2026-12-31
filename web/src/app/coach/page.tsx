import type { Metadata } from "next";
import { MiraChessWorkbench } from "@/components/MiraChessWorkbench";

export const metadata: Metadata = {
  title: "Shaxsiy Shaxmat DNK va O'z Xatolaridan Mashqlar — AI Murabbiy",
  description:
    "Chess.com va Lichess'dagi oxirgi 5-20 ta o'yiningiz asosida Shaxsiy Shaxmat DNK yarating, eng zaif bosqichingizni toping va o'z xatolaringizni qayta yeching.",
  alternates: { canonical: "https://mirachess.online/coach" },
};

export default function CoachPage() {
  return <MiraChessWorkbench initialMode="coach" />;
}
