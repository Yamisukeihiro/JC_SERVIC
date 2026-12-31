export type ExcelNumberFormat = 'text' | 'int' | 'fcfa' | 'percent' | 'date';
export type ExcelCellTone = 'ok' | 'danger' | 'warn';

export interface ExcelTypedCell {
  value: string | number | null | undefined;
  format?: ExcelNumberFormat;
  tone?: ExcelCellTone;
  /** Native Excel formula without leading '=', e.g. 'SUM(B2:B13)'. Cached value is taken from `value`. */
  formula?: string;
}

export type ExcelCellInput = string | number | boolean | null | undefined | ExcelTypedCell;

export type ExcelRowKind = 'title' | 'header' | 'data' | 'total' | 'spacer';

export interface ExcelRowSpec {
  kind?: ExcelRowKind;
  cells: readonly ExcelCellInput[];
}

export interface ExcelSheetSpec {
  name: string;
  rows: readonly ExcelRowSpec[];
  freezeRow?: number;
  autoFilter?: boolean;
  /** Optional explicit merge span for title rows (defaults to full sheet width). */
  titleSpanCols?: number;
}

const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const textEncoder = new TextEncoder();

// Standard IEEE 802.3 CRC-32 lookup table for ZIP archive headers
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(text: string): string {
  // Strip XML 1.0 illegal control characters while keeping \t, \n, \r
  const safe = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function columnIndexToLetters(colIndex: number): string {
  let n = colIndex + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

export function sanitizeExcelSheetName(name: string, usedNames: Set<string>): string {
  const cleaned =
    name
      .replace(/[\[\]:*?/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Feuille';

  let candidate = cleaned;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    candidate = cleaned.slice(0, Math.max(1, 31 - tag.length)).trim() + tag;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Converts an ISO date string (YYYY-MM-DD) to an Excel 1900 serial date integer.
 * Returns null if the string is not a valid calendar date.
 */
export function isoDateToExcelSerial(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const utc = Date.UTC(y, m - 1, d);
  if (!Number.isFinite(utc)) return null;
  const verify = new Date(utc);
  if (
    verify.getUTCFullYear() !== y ||
    verify.getUTCMonth() !== m - 1 ||
    verify.getUTCDate() !== d
  ) {
    return null;
  }
  const epoch = Date.UTC(1899, 11, 30);
  return Math.round((utc - epoch) / 86_400_000);
}

function isTypedCell(cell: ExcelCellInput): cell is ExcelTypedCell {
  return typeof cell === 'object' && cell !== null && 'value' in cell;
}

interface NormalizedCell {
  raw: string | number | null;
  format: ExcelNumberFormat;
  tone?: ExcelCellTone;
  formula?: string;
}

function normalizeCell(cell: ExcelCellInput): NormalizedCell {
  if (cell === null || cell === undefined) {
    return { raw: null, format: 'text' };
  }
  if (typeof cell === 'boolean') {
    return { raw: cell ? 'Oui' : 'Non', format: 'text' };
  }
  if (typeof cell === 'number') {
    return Number.isFinite(cell)
      ? { raw: cell, format: 'int' }
      : { raw: null, format: 'text' };
  }
  if (typeof cell === 'string') {
    return { raw: cell, format: 'text' };
  }
  if (isTypedCell(cell)) {
    const fmt = cell.format ?? 'text';
    const formula = cell.formula?.trim() ? cell.formula.trim().replace(/^=/, '') : undefined;
    const v = cell.value;
    if (v === null || v === undefined) {
      return { raw: null, format: fmt, tone: cell.tone, formula };
    }
    if (fmt === 'date' && typeof v === 'string') {
      const serial = isoDateToExcelSerial(v);
      if (serial !== null) {
        return { raw: serial, format: 'date', tone: cell.tone, formula };
      }
      return { raw: v, format: 'text', tone: cell.tone, formula };
    }
    if (typeof v === 'number') {
      return Number.isFinite(v)
        ? { raw: v, format: cell.format ?? 'int', tone: cell.tone, formula }
        : { raw: null, format: 'text', tone: cell.tone, formula };
    }
    return { raw: String(v), format: fmt, tone: cell.tone, formula };
  }
  return { raw: null, format: 'text' };
}

// Deterministic OOXML style registry so every row kind, format, zebra, and semantic tone maps cleanly.
interface StyleSpec {
  numFmtId: number;
  fontId: number;
  fillId: number;
  borderId: number;
  align: 'left' | 'right' | 'center';
  wrap?: boolean;
}

const STYLE_REGISTRY = (() => {
  const list: StyleSpec[] = [];
  const indexByKey = new Map<string, number>();

  const register = (key: string, spec: StyleSpec): number => {
    const existing = indexByKey.get(key);
    if (existing !== undefined) return existing;
    const idx = list.length;
    list.push(spec);
    indexByKey.set(key, idx);
    return idx;
  };

  // Base core styles (IDs 0..10 preserved cleanly)
  // Fonts: 0=body, 1=white bold (header), 2=forest 12pt bold (title), 3=forest 11pt bold (total),
  //        4=ok bold (#14532D), 5=danger bold (#991B1B), 6=warn bold (#92400E)
  // Fills: 0=none, 1=gray125, 2=header forest (#143827), 3=title sand (#F1EFE8), 4=total mint (#E9F0EA),
  //        5=zebra ivory (#F8F7F3), 6=ok soft (#E8F5EC), 7=danger soft (#FDECEC), 8=warn soft (#FEF5E4)
  // Borders: 0=none, 1=cell thin, 2=total top thin + bottom medium, 3=header dark thin
  // NumFmts: 0=general, 164=int (#,##0), 165=fcfa (#,##0 "FCFA"), 166=percent (0.0 " %"), 167=date (dd/mm/yyyy)
  register('data:text', { numFmtId: 0, fontId: 0, fillId: 0, borderId: 1, align: 'left' });
  register('header', { numFmtId: 0, fontId: 1, fillId: 2, borderId: 3, align: 'left', wrap: true });
  register('title', { numFmtId: 0, fontId: 2, fillId: 3, borderId: 0, align: 'left' });
  register('data:int', { numFmtId: 164, fontId: 0, fillId: 0, borderId: 1, align: 'right' });
  register('data:fcfa', { numFmtId: 165, fontId: 0, fillId: 0, borderId: 1, align: 'right' });
  register('data:percent', { numFmtId: 166, fontId: 0, fillId: 0, borderId: 1, align: 'right' });
  register('total:text', { numFmtId: 0, fontId: 3, fillId: 4, borderId: 2, align: 'left' });
  register('total:int', { numFmtId: 164, fontId: 3, fillId: 4, borderId: 2, align: 'right' });
  register('total:fcfa', { numFmtId: 165, fontId: 3, fillId: 4, borderId: 2, align: 'right' });
  register('total:percent', { numFmtId: 166, fontId: 3, fillId: 4, borderId: 2, align: 'right' });
  register('spacer', { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0, align: 'left' });

  // Date styles (data, zebra, total)
  register('data:date', { numFmtId: 167, fontId: 0, fillId: 0, borderId: 1, align: 'center' });
  register('zebra:date', { numFmtId: 167, fontId: 0, fillId: 5, borderId: 1, align: 'center' });
  register('total:date', { numFmtId: 167, fontId: 3, fillId: 4, borderId: 2, align: 'center' });

  // Zebra data styles
  register('zebra:text', { numFmtId: 0, fontId: 0, fillId: 5, borderId: 1, align: 'left' });
  register('zebra:int', { numFmtId: 164, fontId: 0, fillId: 5, borderId: 1, align: 'right' });
  register('zebra:fcfa', { numFmtId: 165, fontId: 0, fillId: 5, borderId: 1, align: 'right' });
  register('zebra:percent', { numFmtId: 166, fontId: 0, fillId: 5, borderId: 1, align: 'right' });

  // Semantic tone styles (ok / danger / warn) for data and total rows
  const toneDefs: Array<{ tone: ExcelCellTone; fontId: number; fillId: number }> = [
    { tone: 'ok', fontId: 4, fillId: 6 },
    { tone: 'danger', fontId: 5, fillId: 7 },
    { tone: 'warn', fontId: 6, fillId: 8 },
  ];
  const fmtDefs: Array<{ fmt: ExcelNumberFormat; numFmtId: number; align: 'left' | 'right' | 'center' }> = [
    { fmt: 'text', numFmtId: 0, align: 'left' },
    { fmt: 'int', numFmtId: 164, align: 'right' },
    { fmt: 'fcfa', numFmtId: 165, align: 'right' },
    { fmt: 'percent', numFmtId: 166, align: 'right' },
    { fmt: 'date', numFmtId: 167, align: 'center' },
  ];

  for (const { tone, fontId, fillId } of toneDefs) {
    for (const { fmt, numFmtId, align } of fmtDefs) {
      register(`data:${tone}:${fmt}`, { numFmtId, fontId, fillId, borderId: 1, align });
      register(`total:${tone}:${fmt}`, { numFmtId, fontId, fillId, borderId: 2, align });
    }
  }

  return { list, indexByKey };
})();

function styleIdForCell(
  kind: ExcelRowKind,
  isNumeric: boolean,
  format: ExcelNumberFormat,
  isZebra: boolean,
  tone?: ExcelCellTone
): number {
  if (kind === 'spacer') return STYLE_REGISTRY.indexByKey.get('spacer')!;
  if (kind === 'title') return STYLE_REGISTRY.indexByKey.get('title')!;
  if (kind === 'header') return STYLE_REGISTRY.indexByKey.get('header')!;

  const effectiveFmt: ExcelNumberFormat =
    format === 'date' && isNumeric ? 'date' : !isNumeric ? 'text' : format;

  if (kind === 'total') {
    if (tone) {
      return STYLE_REGISTRY.indexByKey.get(`total:${tone}:${effectiveFmt}`) ?? 6;
    }
    return STYLE_REGISTRY.indexByKey.get(`total:${effectiveFmt}`) ?? 6;
  }

  if (tone) {
    return STYLE_REGISTRY.indexByKey.get(`data:${tone}:${effectiveFmt}`) ?? 0;
  }
  const prefix = isZebra ? 'zebra' : 'data';
  return STYLE_REGISTRY.indexByKey.get(`${prefix}:${effectiveFmt}`) ?? 0;
}

function estimateDisplayLength(raw: string | number | null, format: ExcelNumberFormat): number {
  if (raw === null) return 0;
  if (format === 'date') return 12;
  if (typeof raw === 'number') {
    const base = Math.round(Math.abs(raw)).toString();
    const grouped = base.length + Math.floor((base.length - 1) / 3) + (raw < 0 ? 1 : 0);
    if (format === 'fcfa') return grouped + 6;
    if (format === 'percent') return grouped + 4;
    return grouped;
  }
  const lines = raw.split(/\r?\n/);
  return lines.reduce((max, line) => Math.max(max, line.length), 0);
}

function buildWorksheetXml(sheet: ExcelSheetSpec): string {
  const rows = sheet.rows;
  let maxCols = 1;
  for (const row of rows) {
    if (row.cells.length > maxCols) maxCols = row.cells.length;
  }

  const colMaxLengths = new Array<number>(maxCols).fill(8);
  let firstHeaderRowIdx = -1;
  let lastDataRowIdx = -1;
  let headerColCount = 0;
  let dataStripeIndex = 0;

  const rowXmlParts: string[] = [];
  const mergeRefs: string[] = [];

  for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
    const row = rows[rIdx];
    const kind: ExcelRowKind = row.kind ?? 'data';
    const rowNum = rIdx + 1;

    if (kind === 'header') {
      dataStripeIndex = 0;
      if (firstHeaderRowIdx === -1) {
        firstHeaderRowIdx = rowNum;
        headerColCount = row.cells.length;
      }
    }
    if (kind === 'data') {
      lastDataRowIdx = rowNum;
    }

    if (kind === 'spacer' || row.cells.length === 0) {
      dataStripeIndex = 0;
      rowXmlParts.push(`<row r="${rowNum}" ht="12" customHeight="1"/>`);
      continue;
    }

    const isZebra = kind === 'data' && dataStripeIndex % 2 === 1;
    if (kind === 'data') dataStripeIndex += 1;

    const rowHeightAttr =
      kind === 'title'
        ? ' ht="25" customHeight="1"'
        : kind === 'header'
          ? ' ht="24" customHeight="1"'
          : kind === 'total'
            ? ' ht="22" customHeight="1"'
            : '';

    const cellParts: string[] = [];
    const titleSpan =
      kind === 'title' && row.cells.length === 1
        ? Math.max(1, sheet.titleSpanCols ?? maxCols)
        : row.cells.length;
    const colCount = kind === 'title' ? titleSpan : Math.max(row.cells.length, 1);

    if (kind === 'title' && row.cells.length === 1 && titleSpan > 1) {
      mergeRefs.push(`A${rowNum}:${columnIndexToLetters(titleSpan - 1)}${rowNum}`);
    }

    for (let cIdx = 0; cIdx < colCount; cIdx += 1) {
      const normalized =
        kind === 'title' && cIdx >= row.cells.length
          ? { raw: null, format: 'text' as ExcelNumberFormat }
          : normalizeCell(row.cells[cIdx]);
      const colRef = `${columnIndexToLetters(cIdx)}${rowNum}`;
      const isNumeric = typeof normalized.raw === 'number';
      const styleId = styleIdForCell(kind, isNumeric, normalized.format, isZebra, normalized.tone);

      // Update column width estimate (skip merged title banner cells)
      if (kind !== 'title') {
        const len = estimateDisplayLength(normalized.raw, normalized.format);
        if (len > colMaxLengths[cIdx]) colMaxLengths[cIdx] = len;
      }

      if (normalized.formula) {
        const cachedXml = isNumeric ? `<v>${normalized.raw}</v>` : '';
        cellParts.push(
          `<c r="${colRef}" s="${styleId}"><f>${escapeXml(normalized.formula)}</f>${cachedXml}</c>`
        );
      } else if (normalized.raw === null || normalized.raw === '') {
        cellParts.push(`<c r="${colRef}" s="${styleId}"/>`);
      } else if (isNumeric) {
        cellParts.push(`<c r="${colRef}" s="${styleId}"><v>${normalized.raw}</v></c>`);
      } else {
        const str = String(normalized.raw);
        const preserveAttr = /^\s|\s$|\n/.test(str) ? ' xml:space="preserve"' : '';
        cellParts.push(
          `<c r="${colRef}" t="inlineStr" s="${styleId}"><is><t${preserveAttr}>${escapeXml(str)}</t></is></c>`
        );
      }
    }

    rowXmlParts.push(`<row r="${rowNum}"${rowHeightAttr}>${cellParts.join('')}</row>`);
  }

  const lastCol = columnIndexToLetters(Math.max(0, maxCols - 1));
  const lastRow = Math.max(1, rows.length);
  const dimensionRef = `A1:${lastCol}${lastRow}`;

  const freezeRow =
    sheet.freezeRow && sheet.freezeRow > 0 && sheet.freezeRow < lastRow
      ? sheet.freezeRow
      : 0;
  const paneXml =
    freezeRow > 0
      ? `<pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/>`
      : '';

  const colsXml = colMaxLengths
    .map((len, idx) => {
      const width = Math.min(48, Math.max(11, len + 4));
      return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
    })
    .join('');

  const autoFilterXml =
    sheet.autoFilter &&
    firstHeaderRowIdx > 0 &&
    lastDataRowIdx >= firstHeaderRowIdx &&
    headerColCount > 0
      ? `<autoFilter ref="A${firstHeaderRowIdx}:${columnIndexToLetters(headerColCount - 1)}${lastDataRowIdx}"/>`
      : '';

  const mergeCellsXml =
    mergeRefs.length > 0
      ? `<mergeCells count="${mergeRefs.length}">${mergeRefs
          .map((ref) => `<mergeCell ref="${ref}"/>`)
          .join('')}</mergeCells>`
      : '';

  // Strict ECMA-376 CT_Worksheet child element order:
  // sheetPr -> dimension -> sheetViews -> sheetFormatPr -> cols -> sheetData -> autoFilter -> mergeCells -> pageMargins -> pageSetup
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="${dimensionRef}"/>` +
    `<sheetViews><sheetView workbookViewId="0">${paneXml}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="19"/>' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    autoFilterXml +
    mergeCellsXml +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.25" footer="0.25"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    '</worksheet>'
  );
}

function buildStylesXml(): string {
  const xfsXml = STYLE_REGISTRY.list
    .map((s) => {
      const attrs = [
        `numFmtId="${s.numFmtId}"`,
        `fontId="${s.fontId}"`,
        `fillId="${s.fillId}"`,
        `borderId="${s.borderId}"`,
        'xfId="0"',
      ];
      if (s.numFmtId !== 0) attrs.push('applyNumberFormat="1"');
      if (s.fontId !== 0) attrs.push('applyFont="1"');
      if (s.fillId !== 0) attrs.push('applyFill="1"');
      if (s.borderId !== 0) attrs.push('applyBorder="1"');
      const wrapAttr = s.wrap ? ' wrapText="1"' : '';
      if (s.borderId === 0 && s.fillId === 0 && s.fontId === 0 && s.numFmtId === 0) {
        return `<xf ${attrs.join(' ')}/>`;
      }
      attrs.push('applyAlignment="1"');
      return `<xf ${attrs.join(' ')}><alignment horizontal="${s.align}" vertical="center"${wrapAttr}/></xf>`;
    })
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="4">' +
    '<numFmt numFmtId="164" formatCode="#,##0"/>' +
    '<numFmt numFmtId="165" formatCode="#,##0&quot; FCFA&quot;"/>' +
    '<numFmt numFmtId="166" formatCode="0.0&quot; %&quot;"/>' +
    '<numFmt numFmtId="167" formatCode="dd/mm/yyyy"/>' +
    '</numFmts>' +
    '<fonts count="7">' +
    '<font><sz val="11"/><color rgb="FF1C2520"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="12"/><color rgb="FF143827"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF143827"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF14532D"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF991B1B"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF92400E"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="9">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF143827"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1EFE8"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE9F0EA"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8F7F3"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE8F5EC"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFDECEC"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF5E4"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="4">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border>' +
    '<left style="thin"><color rgb="FFDDD9CE"/></left>' +
    '<right style="thin"><color rgb="FFDDD9CE"/></right>' +
    '<top style="thin"><color rgb="FFDDD9CE"/></top>' +
    '<bottom style="thin"><color rgb="FFDDD9CE"/></bottom>' +
    '<diagonal/>' +
    '</border>' +
    '<border>' +
    '<left style="thin"><color rgb="FFDDD9CE"/></left>' +
    '<right style="thin"><color rgb="FFDDD9CE"/></right>' +
    '<top style="thin"><color rgb="FF143827"/></top>' +
    '<bottom style="medium"><color rgb="FF143827"/></bottom>' +
    '<diagonal/>' +
    '</border>' +
    '<border>' +
    '<left style="thin"><color rgb="FF0F2A1D"/></left>' +
    '<right style="thin"><color rgb="FF0F2A1D"/></right>' +
    '<top style="thin"><color rgb="FF0F2A1D"/></top>' +
    '<bottom style="thin"><color rgb="FF0F2A1D"/></bottom>' +
    '<diagonal/>' +
    '</border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${STYLE_REGISTRY.list.length}">${xfsXml}</cellXfs>` +
    '</styleSheet>'
  );
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function buildZipStore(entries: readonly ZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.name);
    const data = entry.data;
    const checksum = crc32(data);
    const size = data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression method: STORE
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0, true); // Mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Compression method: STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // Extra length
    cv.setUint16(32, 0, true); // Comment length
    cv.setUint16(34, 0, true); // Disk number
    cv.setUint16(36, 0, true); // Internal attr
    cv.setUint32(38, 0, true); // External attr
    cv.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

/**
 * Generates a standards-compliant native Excel (.xlsx / OOXML) workbook binary
 * with distinct worksheets, typed numeric/currency/date columns, native formulas,
 * semantic tone styling, merged section titles, zebra striping, and print-ready landscape setup.
 */
export function buildExcelWorkbookBytes(sheetsInput: readonly ExcelSheetSpec[]): Uint8Array {
  const safeSheets =
    sheetsInput.length > 0
      ? sheetsInput
      : [{ name: 'Données', rows: [{ kind: 'header' as const, cells: ['Vide'] }] }];

  const usedNames = new Set<string>();
  const normalizedSheets = safeSheets.map((s) => ({
    ...s,
    name: sanitizeExcelSheetName(s.name, usedNames),
  }));

  const sheetOverrides = normalizedSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheetOverrides +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookSheetsXml = normalizedSheets
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${workbookSheetsXml}</sheets>` +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
    '</workbook>';

  const workbookRelsParts = normalizedSheets.map(
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
  );
  workbookRelsParts.push(
    `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  );

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    workbookRelsParts.join('') +
    '</Relationships>';

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: textEncoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: textEncoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: textEncoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: textEncoder.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', data: textEncoder.encode(buildStylesXml()) },
  ];

  normalizedSheets.forEach((sheet, i) => {
    entries.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: textEncoder.encode(buildWorksheetXml(sheet)),
    });
  });

  return buildZipStore(entries);
}

/**
 * Parses semicolon-delimited CSV (RFC 4180 quotes, UTF-8 BOM, CRLF/LF) into string rows.
 */
export function parseSemicolonCsv(csvText: string): string[][] {
  const input = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ';') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

function inferColumnFormat(header: string): ExcelNumberFormat {
  const norm = header
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/fcfa|xof|montant|tarif|ventes|revenu|cout|marge|benefice|encaissement|depense|mouvement/.test(norm)) {
    return 'fcfa';
  }
  if (/%|taux/.test(norm)) {
    return 'percent';
  }
  if (/telephone|phone|identifiant|id|date|debut|fin|expiration|periode|statut|email|e-mail|note|libelle|reference|nom|prenom|client|service|formule|categorie|source|etat|couverture|devise|base|produit/.test(norm)) {
    return 'text';
  }
  return 'int';
}

function parseCellForExcel(rawText: string, colFormat: ExcelNumberFormat): ExcelCellInput {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  // Remove leading CSV formula-neutralization apostrophe when stored safely as inlineStr text
  // (e.g. phone numbers like '+22670112233 display cleanly as +22670112233 without formula risk)
  const unprefixed = trimmed.startsWith("'+") && /^\+\d[\d\s-]*$/.test(trimmed.slice(1))
    ? trimmed.slice(1)
    : trimmed;

  if (colFormat === 'text') {
    return { value: unprefixed, format: 'text' };
  }

  // Parse clean numeric values (integer or decimal with dot or comma)
  if (/^-?\d+(?:[.,]\d+)?$/.test(unprefixed)) {
    const num = Number(unprefixed.replace(',', '.'));
    if (Number.isFinite(num)) {
      return { value: num, format: colFormat };
    }
  }

  return { value: unprefixed, format: 'text' };
}

/**
 * Converts a semicolon-delimited CSV document into a formatted Excel worksheet
 * with distinct typed columns, frozen header row, auto-filter, and styled Total row.
 */
export function csvToExcelSheet(csvText: string, sheetName: string): ExcelSheetSpec {
  const parsedRows = parseSemicolonCsv(csvText);
  if (parsedRows.length === 0) {
    return {
      name: sheetName,
      rows: [{ kind: 'header', cells: ['Aucune donnée'] }],
    };
  }

  const headers = parsedRows[0];
  const colFormats = headers.map(inferColumnFormat);
  const excelRows: ExcelRowSpec[] = [{ kind: 'header', cells: headers }];

  for (let i = 1; i < parsedRows.length; i += 1) {
    const rawRow = parsedRows[i];
    const firstCell = (rawRow[0] ?? '').trim().toLowerCase();
    const isTotal =
      i === parsedRows.length - 1 &&
      (firstCell.startsWith('total') || firstCell.startsWith('bilan'));
    const cells = headers.map((_, colIdx) =>
      parseCellForExcel(rawRow[colIdx] ?? '', colFormats[colIdx])
    );
    excelRows.push({ kind: isTotal ? 'total' : 'data', cells });
  }

  return {
    name: sheetName,
    rows: excelRows,
    freezeRow: 1,
    autoFilter: true,
  };
}

export function toExcelFilename(filename: string): string {
  if (/\.xlsx$/i.test(filename)) return filename;
  if (/\.csv$/i.test(filename)) return filename.replace(/\.csv$/i, '.xlsx');
  return `${filename}.xlsx`;
}

export function downloadExcelWorkbook(
  filename: string,
  sheets: readonly ExcelSheetSpec[]
): void {
  const bytes = buildExcelWorkbookBytes(sheets);
  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], { type: XLSX_MIME_TYPE });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = toExcelFilename(filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadExcelFromCsv(
  filename: string,
  csvContent: string,
  sheetName = 'Données'
): void {
  downloadExcelWorkbook(filename, [csvToExcelSheet(csvContent, sheetName)]);
}
