/**
 * Merge published MNB Inflation Report refs (ADR 0061).
 * New issue ids append; a changed transcription of the same issue replaces it.
 */

import { digestMnbInflationReport } from './digests.ts'
import type { MnbInflationReportFile, MnbInflationReportIssue } from './types.ts'

export interface MergeMnbInflationReportResult {
  file: MnbInflationReportFile
  appendedIssues: number
  replacedIssues: number
  skippedDuplicates: number
  contentChanged: boolean
}

function cloneIssue(issue: MnbInflationReportIssue): MnbInflationReportIssue {
  return structuredClone(issue)
}

function cloneFile(file: MnbInflationReportFile): MnbInflationReportFile {
  return {
    ...file,
    source: { ...file.source },
    reports: file.reports.map(cloneIssue)
  }
}

function latestIssueId(reports: MnbInflationReportIssue[]): string | null {
  if (reports.length === 0) {
    return null
  }
  return [...reports].sort((a, b) => a.id.localeCompare(b.id))[reports.length - 1].id
}

export function mergeMnbInflationReportFile(
  previous: MnbInflationReportFile | null,
  incoming: MnbInflationReportFile
): MergeMnbInflationReportResult {
  if (!previous) {
    const file = cloneFile(incoming)
    file.reports.sort((a, b) => a.id.localeCompare(b.id))
    file.latestIssueId = latestIssueId(file.reports)
    file.asOf = file.reports.at(-1)?.publishedOn ?? null
    return {
      file,
      appendedIssues: file.reports.length,
      replacedIssues: 0,
      skippedDuplicates: 0,
      contentChanged: true
    }
  }

  const byId = new Map(previous.reports.map((issue) => [issue.id, cloneIssue(issue)]))
  let appendedIssues = 0
  let replacedIssues = 0
  let skippedDuplicates = 0

  for (const issue of incoming.reports) {
    const existing = byId.get(issue.id)
    if (!existing) {
      byId.set(issue.id, cloneIssue(issue))
      appendedIssues += 1
      continue
    }
    const same =
      JSON.stringify({ ...existing, textHu: existing.textHu }) ===
      JSON.stringify({ ...issue, textHu: issue.textHu })
    if (same) {
      skippedDuplicates += 1
      continue
    }
    byId.set(issue.id, cloneIssue(issue))
    replacedIssues += 1
  }

  const reports = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
  const file: MnbInflationReportFile = {
    schemaVersion: incoming.schemaVersion,
    source: { ...incoming.source },
    asOf: reports.at(-1)?.publishedOn ?? previous.asOf,
    generatedAt: incoming.generatedAt,
    latestIssueId: latestIssueId(reports),
    disclaimer: incoming.disclaimer,
    reports
  }
  const contentChanged = digestMnbInflationReport(file) !== digestMnbInflationReport(previous)
  if (!contentChanged) {
    file.generatedAt = previous.generatedAt
  }
  return { file, appendedIssues, replacedIssues, skippedDuplicates, contentChanged }
}
