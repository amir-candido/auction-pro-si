import { parse } from 'csv-parse/sync';
import { validateCreateStaffLotInput, type CreateStaffLotInput } from './staff-lots.ts';

const requiredColumns = [
  'lot_number',
  'title',
  'opening_bid_amount',
  'minimum_bid_increment',
  'scheduled_close_at',
  'effective_close_at',
] as const;
const optionalColumns = ['description', 'category'] as const;
const allowedColumns = new Set<string>([...requiredColumns, ...optionalColumns]);

export const maxBulkLotImportCsvBytes = 48 * 1024;
export const maxBulkLotImportRows = 100;

export interface BulkLotImportRowError {
  code:
    | 'duplicate_lot_number'
    | 'empty_import'
    | 'file_too_large'
    | 'invalid_csv'
    | 'invalid_field'
    | 'row_limit_exceeded'
    | 'unexpected_column';
  fields?: string[];
  line: number;
}

export interface ValidatedBulkLotImportRow {
  input: CreateStaffLotInput;
  line: number;
}

export interface BulkLotImportValidationResult {
  errors: BulkLotImportRowError[];
  rows: ValidatedBulkLotImportRow[];
}

interface ParsedCsvRow {
  info: { lines: number };
  record: Record<string, string>;
}

export function validateBulkLotImportCsv(csv: string): BulkLotImportValidationResult {
  if (Buffer.byteLength(csv, 'utf8') > maxBulkLotImportCsvBytes) {
    return {
      errors: [{ code: 'file_too_large', line: 1 }],
      rows: [],
    };
  }

  let parsedRows: ParsedCsvRow[];

  try {
    parsedRows = parse(csv, {
      bom: true,
      columns: true,
      info: true,
      relax_column_count: false,
      skip_empty_lines: true,
      trim: true,
    }) as ParsedCsvRow[];
  } catch {
    return { errors: [{ code: 'invalid_csv', line: 1 }], rows: [] };
  }

  const columnValidation = validateColumns(csv);

  if (columnValidation.length > 0) {
    return { errors: columnValidation, rows: [] };
  }

  if (parsedRows.length === 0) {
    return { errors: [{ code: 'empty_import', line: 1 }], rows: [] };
  }

  if (parsedRows.length > maxBulkLotImportRows) {
    return {
      errors: [{ code: 'row_limit_exceeded', line: parsedRows[maxBulkLotImportRows].info.lines }],
      rows: [],
    };
  }

  const errors: BulkLotImportRowError[] = [];
  const rows: ValidatedBulkLotImportRow[] = [];
  const lotNumberLines = new Map<string, number>();

  for (const parsedRow of parsedRows) {
    const validation = validateCreateStaffLotInput(parsedRow.record);

    if (!validation.input) {
      errors.push({
        code: 'invalid_field',
        fields: [...new Set(validation.issues.map((issue) => issue.field))],
        line: parsedRow.info.lines,
      });
      continue;
    }

    const lotNumber = validation.input.lotNumber;

    if (lotNumberLines.has(lotNumber)) {
      errors.push({
        code: 'duplicate_lot_number',
        fields: ['lot_number'],
        line: parsedRow.info.lines,
      });
      continue;
    }

    lotNumberLines.set(lotNumber, parsedRow.info.lines);
    rows.push({ input: validation.input, line: parsedRow.info.lines });
  }

  return { errors, rows: errors.length === 0 ? rows : [] };
}

function validateColumns(csv: string): BulkLotImportRowError[] {
  let columns: string[];

  try {
    columns = parse(csv, {
      bom: true,
      from_line: 1,
      relax_column_count: true,
      to_line: 1,
      trim: true,
    })[0] as string[];
  } catch {
    return [{ code: 'invalid_csv', line: 1 }];
  }

  const errors: BulkLotImportRowError[] = [];
  const seenColumns = new Set<string>();

  for (const column of columns) {
    if (!allowedColumns.has(column) || seenColumns.has(column)) {
      errors.push({ code: 'unexpected_column', fields: [column], line: 1 });
    }

    seenColumns.add(column);
  }

  for (const column of requiredColumns) {
    if (!seenColumns.has(column)) {
      errors.push({ code: 'invalid_field', fields: [column], line: 1 });
    }
  }

  return errors;
}
