export type ExcelNumberFormat = 'text' | 'int' | 'fcfa' | 'percent';

export interface ExcelTypedCell {
  value: string | number | null | undefined;
  format?: ExcelNumberFormat;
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
  const cleaned = name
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

function isTypedCell(cell: ExcelCellInput): cell is ExcelTypedCell {
  return typeof cell === 'object' && cell !== null && 'value' in cell;
}

function normalizeCell(cell: ExcelCellInput): {
  raw: string | number | null;
  format: ExcelNumberFormat;
} {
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
    const v = cell.value;
    if (v === null || v === undefined) return { raw: null, format: cell.format ?? 'text' };
    if (typeof v === 'number') {
      return Number.isFinite(v)
        ? { raw: v, format: cell.format ?? 'int' }
        : { raw: null, format: 'text' };
    }
    return { raw: String(v), format: cell.format ?? 'text' };
  }
  return { raw: null, format: 'text' };
}

function styleIdForCell(kind: ExcelRowKind, isNumeric: boolean, format: ExcelNumberFormat): number {
  if (kind === 'spacer') return 10;
  if (kind === 'title') return 2;
  if (kind === 'header') return 1;
  if (kind === 'total') {
    if (!isNumeric) return 6;
    if (format === 'fcfa') return 8;
    if (format === 'percent') return 9;
    return 7;
  }
  if (!isNumeric) return 0;
  if (format === 'fcfa') return 4;
  if (format === 'percent') return 5;
  return 3;
}

function estimateDisplayLength(raw: string | number | null, format: ExcelNumberFormat): number {
  if (raw === null) return 0;
  if (typeof raw === 'number') {
    const base = Math.round(Math.abs(raw)).toString();
    const grouped = base.length + Math.floor((base.length - 1) / 3) + (raw < 0 ? 1 : 0);
    if (format === 'fcfa') return grouped + 5;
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

  const rowXmlParts: string[] = [];

  for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
    const row = rows[rIdx];
    const kind: ExcelRowKind = row.kind ?? 'data';
    const rowNum = rIdx + 1;

    if (kind === 'header' && firstHeaderRowIdx === -1) {
      firstHeaderRowIdx = rowNum;
      headerColCount = row.cells.length;
    }
    if (kind === 'data') {
      lastDataRowIdx = rowNum;
    }

    if (kind === 'spacer' || row.cells.length === 0) {
      rowXmlParts.push(`<row r="${rowNum}" ht="12" customHeight="1"/>`);
      continue;
    }

    const rowHeightAttr =
      kind === 'title'
        ? ' ht="24" customHeight="1"'
        : kind === 'header'
          ? ' ht="23" customHeight="1"'
          : kind === 'total'
            ? ' ht="21" customHeight="1"'
            : '';

    const cellParts: string[] = [];
    const colCount = kind === 'title' ? row.cells.length : Math.max(row.cells.length, 1);

    for (let cIdx = 0; cIdx < colCount; cIdx += 1) {
      const normalized = normalizeCell(row.cells[cIdx]);
      const colRef = `${columnIndexToLetters(cIdx)}${rowNum}`;
      const isNumeric = typeof normalized.raw === 'number';
      const styleId = styleIdForCell(kind, isNumeric, normalized.format);

      // Update column width estimate (skip wide title banner cells in col 0)
      if (kind !== 'title') {
        const len = estimateDisplayLength(normalized.raw, normalized.format);
        if (len > colMaxLengths[cIdx]) colMaxLengths[cIdx] = len;
      }

      if (normalized.raw === null || normalized.raw === '') {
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
      const width = Math.min(46, Math.max(11, len + 4));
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

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="${dimensionRef}"/>` +
    `<sheetViews><sheetView workbookViewId="0">${paneXml}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="19"/>' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    autoFilterXml +
    '</worksheet>'
  );
}

function buildStylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3">' +
    '<numFmt numFmtId="164" formatCode="#,##0"/>' +
    '<numFmt numFmtId="165" formatCode="#,##0&quot; FCFA&quot;"/>' +
    '<numFmt numFmtId="166" formatCode="0.0&quot; %&quot;"/>' +
    '</numFmts>' +
    '<fonts count="4">' +
    '<font><sz val="11"/><color rgb="FF1C2520"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="12"/><color rgb="FF143827"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF143827"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="5">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF143827"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1EFE8"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE9F0EA"/><bgColor indexed="64"/></patternFill></fill>' +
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
    '<cellXfs count="11">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="3" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="165" fontId="3" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="166" fontId="3" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '</cellXfs>' +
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
 * with distinct worksheets, typed numeric/currency columns, styled headers, and auto-fitted widths.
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
