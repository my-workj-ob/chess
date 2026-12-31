import type { MoveCategory } from "./types";

export const CATEGORY_BADGE_CLASS: Record<MoveCategory, string> = {
  book: "bg-[#06B6D4]/15 text-[#22D3EE] border-[#06B6D4]/30",
  forced: "bg-[#64748B]/15 text-[#CBD5E1] border-[#64748B]/30",
  brilliant: "bg-[#06B6D4]/20 text-[#22D3EE] border-[#06B6D4]/40",
  great: "bg-[#38BDF8]/15 text-[#7DD3FC] border-[#38BDF8]/30",
  best: "bg-[#10B981]/15 text-[#34D399] border-[#10B981]/30",
  excellent: "bg-[#10B981]/10 text-[#6EE7B7] border-[#10B981]/25",
  good: "bg-[#94A3B8]/15 text-[#CBD5E1] border-[#94A3B8]/30",
  inaccuracy: "bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30",
  mistake: "bg-[#F97316]/15 text-[#FB923C] border-[#F97316]/30",
  blunder: "bg-[#EF4444]/15 text-[#F87171] border-[#EF4444]/35",
};

export const CATEGORY_TEXT_CLASS: Record<MoveCategory, string> = {
  book: "text-[#22D3EE]",
  forced: "text-[#94A3B8]",
  brilliant: "text-[#22D3EE]",
  great: "text-[#38BDF8]",
  best: "text-[#10B981]",
  excellent: "text-[#34D399]",
  good: "text-[#CBD5E1]",
  inaccuracy: "text-[#F59E0B]",
  mistake: "text-[#F97316]",
  blunder: "text-[#EF4444]",
};
