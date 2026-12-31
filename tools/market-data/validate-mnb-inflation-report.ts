/**
 * Schema checks for published MNB Inflation Report refs (ADR 0061).
 */

import {
  MNB_INFLATION_REPORT_REF_PATH,
  SCHEMA_VERSION,
  type MnbInflationReportFile
} from './types.ts'
import type { MarketTreeState } from './merge.ts'

export class ValidateMnbInflationReportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidateMnbInflationReportError'
  }
}

export function validateMnbInflationReport(tree: MarketTreeState): void {
  const file = tree.mnbInflationReport
  if (!file) {
    if (
      tree.manifest?.refs?.mnbInflationReport ||
      tree.manifest?.digests[MNB_INFLATION_REPORT_REF_PATH]
    ) {
      throw new ValidateMnbInflationReportError(
        'manifest references mnbInflationReport but file is missing'
      )
    }
    return
  }
  assertMnbInflationReportFile(file)
  const refPath = tree.manifest?.refs?.mnbInflationReport
  if (refPath && refPath !== MNB_INFLATION_REPORT_REF_PATH) {
    throw new ValidateMnbInflationReportError(
      `manifest.refs.mnbInflationReport must be ${MNB_INFLATION_REPORT_REF_PATH}, got ${refPath}`
    )
  }
}

export function assertMnbInflationReportFile(file: MnbInflationReportFile): void {
  if (file.schemaVersion !== SCHEMA_VERSION) {
    throw new ValidateMnbInflationReportError(
      `mnbInflationReport schemaVersion must be ${SCHEMA_VERSION}`
    )
  }
  if (file.source?.id !== 'mnb-inflation-report') {
    throw new ValidateMnbInflationReportError(
      'mnbInflationReport.source.id must be mnb-inflation-report'
    )
  }
  if (!Array.isArray(file.reports)) {
    throw new ValidateMnbInflationReportError('mnbInflationReport.reports must be an array')
  }
  let prev = ''
  for (const report of file.reports) {
    if (!/^\d{4}-\d{2}$/.test(report.id)) {
      throw new ValidateMnbInflationReportError(`Bad mnbInflationReport issue id: ${report.id}`)
    }
    if (prev && report.id <= prev) {
      throw new ValidateMnbInflationReportError(
        `mnbInflationReport reports must be ascending unique ids: ${prev} then ${report.id}`
      )
    }
    prev = report.id
    if (!report.textHu || typeof report.textHu !== 'string') {
      throw new ValidateMnbInflationReportError(`mnbInflationReport ${report.id} missing textHu`)
    }
    if (!Array.isArray(report.annual) || report.annual.length === 0) {
      throw new ValidateMnbInflationReportError(`mnbInflationReport ${report.id} missing annual rows`)
    }
  }
}
