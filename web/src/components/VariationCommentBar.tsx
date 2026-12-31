"use client";

import React, { useEffect, useState } from "react";
import { ArrowUpCircle, CornerUpLeft, GitBranch, MessageSquare, Trash2 } from "lucide-react";
import type { MoveTreeNode } from "@/lib/moveTree";
import type { Language } from "@/lib/types";

interface VariationCommentBarProps {
  lang: Language;
  activeNodeId: string;
  activeComment: string;
  inVariation: boolean;
  siblingVariations: MoveTreeNode[];
  childVariations: MoveTreeNode[];
  onSelectNode: (id: string) => void;
  onReturnToMainline: () => void;
  onPromoteVariation: () => void;
  onDeleteVariation: () => void;
  onSaveComment: (text: string) => void;
}

export function VariationCommentBar({
  lang,
  activeNodeId,
  activeComment,
  inVariation,
  siblingVariations,
  childVariations,
  onSelectNode,
  onReturnToMainline,
  onPromoteVariation,
  onDeleteVariation,
  onSaveComment,
}: VariationCommentBarProps) {
  const [editingComment, setEditingComment] = useState(false);
  const [draft, setDraft] = useState(activeComment);

  useEffect(() => {
    setDraft(activeComment);
    setEditingComment(false);
  }, [activeNodeId, activeComment]);

  const hasBranches = inVariation || siblingVariations.length > 1 || childVariations.length > 1;

  return (
    <div className="rounded-lg border border-[#232B38] bg-[#12161E] p-2.5 space-y-2">
      {hasBranches && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <GitBranch className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            {siblingVariations.length > 1 &&
              siblingVariations.map((node, idx) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode(node.id)}
                  className={`h-6 px-2 rounded font-mono text-[11px] cursor-pointer ${
                    node.id === activeNodeId
                      ? "bg-[#38BDF8]/20 border border-[#38BDF8]/50 text-[#7DD3FC] font-semibold"
                      : "bg-[#171D28] border border-[#252E3E] text-[#CBD5E1] hover:bg-[#1E2635]"
                  }`}
                >
                  {idx === 0 ? `${node.san}` : `(${node.san})`}
                </button>
              ))}
            {siblingVariations.length <= 1 &&
              childVariations.length > 1 &&
              childVariations.map((node, idx) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode(node.id)}
                  className="h-6 px-2 rounded font-mono text-[11px] bg-[#171D28] border border-[#252E3E] text-[#CBD5E1] hover:bg-[#1E2635] cursor-pointer"
                >
                  {idx === 0 ? node.san : `(${node.san})`}
                </button>
              ))}
          </div>

          {inVariation && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onPromoteVariation}
                className="inline-flex items-center gap-1 h-6 px-2 rounded border border-[#10B981]/40 bg-[#10B981]/12 text-[11px] font-medium text-[#34D399] cursor-pointer"
                title={lang === "uz" ? "Asosiy yo'nalish qilish" : "Promote to main line"}
              >
                <ArrowUpCircle className="w-3 h-3" />
                <span>{lang === "uz" ? "Asosiy" : "Promote"}</span>
              </button>
              <button
                type="button"
                onClick={onDeleteVariation}
                className="inline-flex items-center justify-center h-6 w-6 rounded border border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FCA5A5] cursor-pointer"
                title={lang === "uz" ? "Variantni o'chirish" : "Delete variation"}
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onReturnToMainline}
                className="inline-flex items-center gap-1 h-6 px-2 rounded border border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[11px] font-medium text-[#7DD3FC] cursor-pointer"
              >
                <CornerUpLeft className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {editingComment ? (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            maxLength={500}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onSaveComment(draft);
                setEditingComment(false);
              } else if (e.key === "Escape") {
                setDraft(activeComment);
                setEditingComment(false);
              }
            }}
            placeholder={lang === "uz" ? "Bu yurishga shaxsiy izoh yozing..." : "Add a note for this move..."}
            className="flex-1 min-w-0 h-8 px-2.5 rounded border border-[#2A3447] bg-[#0B0E13] text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
            autoFocus
          />
          <button
            type="button"
            onClick={() => {
              onSaveComment(draft);
              setEditingComment(false);
            }}
            className="h-8 px-2.5 rounded bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer shrink-0"
          >
            {lang === "uz" ? "Saqlash" : "Save"}
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setEditingComment(true)}
            className="flex items-center gap-1.5 text-left text-xs text-[#94A3B8] hover:text-[#E2E8F0] min-w-0 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
            <span className="truncate">
              {activeComment
                ? activeComment
                : lang === "uz"
                  ? "Yurishga shaxsiy izoh qo'shish..."
                  : "Add personal note to this move..."}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
