import { stringify } from 'csv-stringify/sync';

export const VALID_CSV_COLUMNS = ['name', 'email', 'department'];
export const INVALID_CSV_COLUMNS = [
  'record_number',
  'name',
  'email',
  'department',
  'errors',
];

export function exportRecordsCsv(records, kind) {
  if (kind !== 'valid' && kind !== 'invalid') {
    throw new Error(`Unsupported export kind: ${kind}`);
  }

  const filtered = records.filter((record) =>
    kind === 'valid' ? record.valid : !record.valid,
  );

  if (kind === 'valid') {
    return stringify(
      filtered.map(({ name, email, department }) => ({ name, email, department })),
      {
        header: true,
        columns: VALID_CSV_COLUMNS,
        record_delimiter: '\r\n',
      },
    );
  }

  return stringify(
    filtered.map(({ recordNumber, name, email, department, errors }) => ({
      record_number: recordNumber,
      name,
      email,
      department,
      errors: errors.join('；'),
    })),
    {
      header: true,
      columns: INVALID_CSV_COLUMNS,
      record_delimiter: '\r\n',
    },
  );
}
