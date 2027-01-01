import { Suspense } from "react";
import { Shell } from "@/shell";
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <Suspense><Shell>{children}</Shell></Suspense>;
}
