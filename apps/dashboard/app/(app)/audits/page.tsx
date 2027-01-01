"use client";
import { Issues } from "@/issues";
import { PageHeader } from "@/ui";
export default function Audits() {
  return <><PageHeader title="Detected Issues" text="Problems found on your pages. An issue closes by itself when a later crawl shows it is fixed." /><Issues /></>;
}
