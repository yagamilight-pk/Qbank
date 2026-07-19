import type { NormalizedQuestion } from '@stepwise/schemas';

export type ValidationReport = {
  generatedAt: string;
  totals: {
    records: number;
    valid: number;
    needsReview: number;
    invalid: number;
    warnings: number;
    errors: number;
    duplicateSourceIds: number;
    duplicateHashes: number;
    missingMedia: number;
  };
  issueCounts: Record<string, number>;
};

export function createValidationReport(
  records: readonly NormalizedQuestion[],
): ValidationReport {
  const sourceIds = new Set<string>();
  const hashes = new Set<string>();
  let duplicateSourceIds = 0;
  let duplicateHashes = 0;
  const issueCounts: Record<string, number> = {};
  for (const record of records) {
    if (sourceIds.has(record.source.questionId)) duplicateSourceIds += 1;
    sourceIds.add(record.source.questionId);
    if (hashes.has(record.source.contentHash)) duplicateHashes += 1;
    hashes.add(record.source.contentHash);
    for (const entry of [...record.validation.errors, ...record.validation.warnings]) {
      issueCounts[entry.code] = (issueCounts[entry.code] ?? 0) + 1;
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      records: records.length,
      valid: records.filter((record) => record.validation.status === 'valid').length,
      needsReview: records.filter((record) => record.validation.status === 'needs-review')
        .length,
      invalid: records.filter((record) => record.validation.status === 'invalid').length,
      warnings: records.reduce((total, record) => total + record.validation.warnings.length, 0),
      errors: records.reduce((total, record) => total + record.validation.errors.length, 0),
      duplicateSourceIds,
      duplicateHashes,
      missingMedia: records.filter((record) =>
        record.media.some((media) => media.status !== 'available'),
      ).length,
    },
    issueCounts,
  };
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/gu,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
      })[character] ?? character,
  );
}

export function renderValidationReportHtml(report: ValidationReport): string {
  const issues = Object.entries(report.issueCounts)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([code, count]) => `<tr><td>${escapeHtml(code)}</td><td>${count}</td></tr>`)
    .join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Stepwise validation report</title>
<style>body{font:14px/1.5 "Segoe UI",sans-serif;color:#17212b;max-width:920px;margin:40px auto;padding:0 24px}h1{font-size:28px}dl{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}dl div{background:#eef3f6;padding:12px;border-radius:6px}dt{font-size:12px;color:#52606d}dd{font-size:24px;margin:2px 0}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:9px;border-bottom:1px solid #d9e2e8}</style>
</head><body><h1>Validation report</h1><p>Generated ${escapeHtml(report.generatedAt)}</p><dl>
${Object.entries(report.totals)
  .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`)
  .join('')}
</dl><h2>Issue counts</h2><table><thead><tr><th>Code</th><th>Count</th></tr></thead><tbody>${issues}</tbody></table></body></html>`;
}
