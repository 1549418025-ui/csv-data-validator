import { parse } from 'csv-parse/sync';

export const REQUIRED_COLUMNS = ['name', 'email', 'department'];
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class CsvValidationError extends Error {
  constructor(message, code = 'CSV_INVALID') {
    super(message);
    this.name = 'CsvValidationError';
    this.code = code;
    this.status = 422;
  }
}

/**
 * 仅忽略引号之外的空行/纯空白物理行；引号字段内部换行属于字段内容，必须保留。
 */
export function stripBlankPhysicalLines(text) {
  let inQuotes = false;
  let line = '';
  let lineHasNonWhitespace = false;
  let result = '';

  const flushLine = (keepNewline) => {
    if (lineHasNonWhitespace || inQuotes) {
      result += line + (keepNewline ? '\n' : '');
    }
    line = '';
    lineHasNonWhitespace = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      inQuotes = !inQuotes;
      line += char;
      lineHasNonWhitespace = true;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      flushLine(true);
    } else {
      line += char;
      if (inQuotes || char.trim() !== '') lineHasNonWhitespace = true;
    }
  }
  flushLine(false);
  return result;
}

function parseFriendlyError(error) {
  if (
    error.code === 'CSV_RECORD_INCONSISTENT_FIELDS_LENGTH' ||
    error.code === 'CSV_RECORD_INCONSISTENT_COLUMNS'
  ) {
    return new CsvValidationError('CSV 无法解析：部分数据列的数量与表头不一致，请检查多余分隔符或未闭合引号。', 'CSV_PARSE_ERROR');
  }
  if (error.code === 'CSV_QUOTE_NOT_CLOSED') {
    return new CsvValidationError('CSV 无法解析：存在未闭合的引号，请检查双引号配对。', 'CSV_PARSE_ERROR');
  }
  if (
    error.code === 'CSV_INVALID_OPENING_QUOTE' ||
    error.code === 'CSV_INVALID_CLOSING_QUOTE' ||
    error.code === 'CSV_NON_QUOTED_COLUMN'
  ) {
    const lineText = error.lines ? `（约第 ${error.lines} 行）` : '';
    return new CsvValidationError(
      `CSV 无法解析：引号格式不正确${lineText}。字段内如需双引号，请写成两个连续双引号。`,
      'CSV_PARSE_ERROR',
    );
  }
  return new CsvValidationError('CSV 无法解析：文件格式不符合标准 CSV 规则，请检查逗号分隔符和双引号写法。', 'CSV_PARSE_ERROR');
}

/**
 * 解析并校验 CSV Buffer，不触碰数据库，失败时抛出 CsvValidationError。
 */
export function validateCsvBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new CsvValidationError('文件为空，请上传包含表头的 CSV 文件。', 'EMPTY_FILE');
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new CsvValidationError('文件不是有效的 UTF-8 编码，请先转换为 UTF-8（可带 BOM）后重试。', 'INVALID_ENCODING');
  }

  const normalized = stripBlankPhysicalLines(text.replace(/^\uFEFF/, ''));
  if (normalized.trim() === '') {
    throw new CsvValidationError('文件为空或仅包含空白行，请上传包含表头的 CSV 文件。', 'EMPTY_FILE');
  }

  let rows;
  try {
    rows = parse(normalized, {
      columns: false,
      skip_empty_lines: false,
      trim: false,
      relax_quotes: false,
      relax_column_count: false,
      record_delimiter: ['\r\n', '\n', '\r'],
    });
  } catch (error) {
    throw parseFriendlyError(error);
  }

  if (!rows.length || rows[0].every((cell) => cell.trim() === '')) {
    throw new CsvValidationError('文件为空，未找到 CSV 表头。', 'EMPTY_FILE');
  }

  const headers = rows[0].map((header) => header.trim());
  const missing = REQUIRED_COLUMNS.filter(
    (column) => !headers.includes(column),
  );
  if (missing.length) {
    throw new CsvValidationError(
      `缺少必需列：${missing.join('、')}。表头必须包含 name、email、department（区分大小写）。`,
      'MISSING_COLUMNS',
    );
  }

  const duplicates = REQUIRED_COLUMNS.filter(
    (column) => headers.filter((header) => header === column).length > 1,
  );
  if (duplicates.length) {
    throw new CsvValidationError(
      `表头包含重复列：${duplicates.join('、')}，请保留唯一列名。`,
      'DUPLICATE_COLUMNS',
    );
  }

  const nameIndex = headers.indexOf('name');
  const emailIndex = headers.indexOf('email');
  const departmentIndex = headers.indexOf('department');
  const seenEmails = new Map();
  const records = [];

  for (const row of rows.slice(1)) {
    const name = (row[nameIndex] ?? '').trim();
    const email = (row[emailIndex] ?? '').trim();
    const department = (row[departmentIndex] ?? '').trim();
    const errors = [];

    if (name === '') errors.push('姓名不能为空');
    if (email === '') {
      errors.push('邮箱不能为空');
    } else if (!EMAIL_PATTERN.test(email)) {
      errors.push('邮箱格式不正确');
    }

    if (errors.length === 0) {
      const emailKey = email.toLowerCase();
      if (seenEmails.has(emailKey)) {
        errors.push(`邮箱与第 ${seenEmails.get(emailKey)} 条记录重复`);
      } else {
        seenEmails.set(emailKey, records.length + 1);
      }
    }

    records.push({
      recordNumber: records.length + 1,
      name,
      email,
      department,
      valid: errors.length === 0,
      errors,
    });
  }

  const validCount = records.filter((record) => record.valid).length;
  return {
    totalCount: records.length,
    validCount,
    invalidCount: records.length - validCount,
    records,
  };
}
