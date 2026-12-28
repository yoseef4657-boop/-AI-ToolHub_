import type { ParsedDataSummary } from '../types';

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(headerLine: string): string {
  const commaCount = (headerLine.match(/,/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const tabCount = (headerLine.match(/\t/g) || []).length;
  if (tabCount > commaCount && tabCount > semiCount) return '\t';
  if (semiCount > commaCount) return ';';
  return ',';
}

export function parseStructuredData(rawText: string, fileName = 'بيانات مُدخلة'): ParsedDataSummary | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  let headers: string[] = [];
  let rows: string[][] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
        ? [parsed]
        : [];
      if (arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null) {
        const keySet = new Set<string>();
        arr.slice(0, 500).forEach((item) => {
          if (item && typeof item === 'object') {
            Object.keys(item).forEach((k) => keySet.add(k));
          }
        });
        headers = Array.from(keySet);
        rows = arr.slice(0, 500).map((item) =>
          headers.map((h) => {
            const val = (item as Record<string, unknown>)[h];
            return val === null || val === undefined ? '' : String(val);
          })
        );
      }
    } catch {
      return null;
    }
  } else {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) return null;

    const delimiter = detectDelimiter(lines[0]);
    headers = splitDelimitedLine(lines[0], delimiter);
    if (headers.length < 2) return null;

    rows = lines.slice(1, 501).map((line) => {
      const cols = splitDelimitedLine(line, delimiter);
      while (cols.length < headers.length) cols.push('');
      return cols.slice(0, headers.length);
    });
  }

  if (headers.length === 0 || rows.length === 0) return null;

  let missingCellsTotal = 0;
  const numericStats: ParsedDataSummary['numericStats'] = [];

  headers.forEach((header, colIdx) => {
    const nums: number[] = [];
    let missing = 0;
    let nonEmpty = 0;

    rows.forEach((row) => {
      const raw = (row[colIdx] ?? '').trim();
      if (!raw || raw.toLowerCase() === 'null' || raw.toLowerCase() === 'na' || raw === '-') {
        missing++;
        missingCellsTotal++;
      } else {
        nonEmpty++;
        const cleaned = raw.replace(/[,،\s$€£%]/g, '');
        const n = Number(cleaned);
        if (cleaned !== '' && Number.isFinite(n)) {
          nums.push(n);
        }
      }
    });

    if (nonEmpty > 0 && nums.length >= Math.max(2, Math.floor(nonEmpty * 0.7))) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      numericStats.push({
        column: header,
        count: nums.length,
        missing,
        min,
        max,
        avg: sum / nums.length,
        sum,
      });
    }
  });

  const statsLines = numericStats.map(
    (s) =>
      `- ${s.column}: العدد=${s.count}، المفقود=${s.missing}، الأدنى=${s.min.toFixed(2)}، الأعلى=${s.max.toFixed(2)}، المتوسط=${s.avg.toFixed(2)}، المجموع=${s.sum.toFixed(2)}`
  );

  const sampleCsv = [
    headers.join(' | '),
    ...rows.slice(0, 25).map((r) => r.join(' | ')),
  ].join('\n');

  const rawTextForAi = [
    `اسم المصدر: ${fileName}`,
    `عدد الصفوف: ${rows.length} | عدد الأعمدة: ${headers.length} | الخلايا المفقودة: ${missingCellsTotal}`,
    `الأعمدة: ${headers.join(', ')}`,
    statsLines.length ? `إحصائيات رقمية أولية:\n${statsLines.join('\n')}` : '',
    `عينة من البيانات (أول ${Math.min(25, rows.length)} صف):\n${sampleCsv}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    fileName,
    rowCount: rows.length,
    columnCount: headers.length,
    headers,
    previewRows: rows.slice(0, 8),
    numericStats,
    missingCellsTotal,
    rawTextForAi,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
