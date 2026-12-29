"use client";
import type { Narrow } from "./lists";
import { useNames } from "@/lib/hooks";
import { STAGE, STAGES } from "./incident";

/** The filters that the lists of the threat detection share. */
export function useDetectionFilters() {
  const n = useNames();
  const platform: Narrow = { many: true, key: "platform", label: "Platform", options: ["active_directory", "entra", "okta", "ping", "aws", "kubernetes", "github"].map((k) => [k, n.short(k)]) };
  const stage: Narrow = { many: true, key: "stage", label: "Stage", options: STAGES.filter(Boolean).map((k) => [k, STAGE[k][0]]) };
  const severity: Narrow = { many: true, key: "severity", label: "Severity", options: [["critical", "Critical"], ["high", "High"], ["medium", "Medium"], ["low", "Low"]] };
  return { platform, stage, severity };
}
