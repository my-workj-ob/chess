import type React from "react";
import { notFound } from "next/navigation";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const isDev = process.env.NODE_ENV === "development";
  const isMgmt = process.env.NEXT_PUBLIC_ADMIN_MODE === "management";
  if (!isDev && !isMgmt) {
    notFound();
  }
  return <>{children}</>;
}
