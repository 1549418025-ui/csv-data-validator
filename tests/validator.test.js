import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'csv-parse/sync';
import { exportRecordsCsv } from '../server/services/csv-exporter.js';
import {
  CsvValidationError,
  validateCsvBuffer,
} from '../server/services/csv-validator.js';

const sampleBuffer = readFileSync(new URL('../sample.csv', import.meta.url));

function expectCsvError(input, pattern, code) {
  assert.throws(
    () => validateCsvBuffer(Buffer.isBuffer(input) ? input : Buffer.from(input)),
    (error) => {
      assert.ok(error instanceof CsvValidationError);
      assert.match(error.message, pattern);
      if (code) assert.equal(error.code, code);
      return true;
    },
  );
}

test('统一验收样例：6 条中合格 3 条，重复/必填/格式错误准确且保留逗号姓名', () => {
  const result = validateCsvBuffer(sampleBuffer);

  assert.equal(result.totalCount, 6);
  assert.equal(result.validCount, 3);
  assert.equal(result.invalidCount, 3);
  assert.deepEqual(
    result.records.map((record) => record.recordNumber),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    result.records.map((record) => record.valid),
    [true, true, false, false, false, true],
  );
  assert.equal(result.records[2].email, 'ZHANGSAN@example.com');
  assert.deepEqual(result.records[2].errors, ['邮箱与第 1 条记录重复']);
  assert.deepEqual(result.records[3].errors, ['姓名不能为空']);
  assert.deepEqual(result.records[4].errors, ['邮箱格式不正确']);
  assert.equal(result.records[5].name, '孙七,实习');
});

test('先检查必填再检查非空邮箱格式，同一记录可返回多个错误', () => {
  const result = validateCsvBuffer(
    Buffer.from(
      [
        'name,email,department',
        ',,',
        '只有姓名,,',
        ',invalid-email,研发',
        '李四,invalid-email,财务',
        '多人多错,also-bad,测试',
        '有效,ok@example.com,',
        '',
      ].join('\n'),
      'utf8',
    ),
  );

  assert.deepEqual(result.records[0].errors, ['姓名不能为空', '邮箱不能为空']);
  assert.deepEqual(result.records[1].errors, ['邮箱不能为空']);
  assert.deepEqual(result.records[2].errors, ['姓名不能为空', '邮箱格式不正确']);
  assert.deepEqual(result.records[3].errors, ['邮箱格式不正确']);
  assert.deepEqual(result.records[4].errors, ['邮箱格式不正确']);
  assert.equal(result.records[5].valid, true);
  assert.equal(result.records[5].department, '');
});

test('邮箱忽略大小写去重，清洗首尾空白；先前不合格记录不占用邮箱', () => {
  const result = validateCsvBuffer(
    Buffer.from(
      [
        'name,email,department',
        ',First@Example.com,甲组',
        '有效一, first@example.com ,乙组',
        '有效二,FIRST@example.com,丙组',
        ',invalid@other.com,丁组',
        '',
      ].join('\n'),
      'utf8',
    ),
  );

  // 第 1 条因姓名为空不合格，不占邮箱；第 2 条占 first@example.com。
  assert.equal(result.records[1].valid, true);
  assert.equal(result.records[1].email, 'first@example.com');
  assert.equal(result.records[1].department, '乙组');
  assert.equal(result.records[2].valid, false);
  assert.deepEqual(result.records[2].errors, ['邮箱与第 2 条记录重复']);
  assert.equal(result.records[3].valid, false);
});

test('空行和纯空白物理行被忽略，但 ,, 与空白字段行仍参与编号和校验', () => {
  const input = '\uFEFFdepartment,email,name\r\n\r\n  \t  \r\n 研发 , zhang@example.com , 张三 \r\n\r\n,,  \r\n  ,  ,  \r\n"研发,一组",multi@example.com,"张\n\n三"\r\n';
  const result = validateCsvBuffer(Buffer.from(input, 'utf8'));

  assert.equal(result.totalCount, 4);
  assert.equal(result.validCount, 2);
  assert.equal(result.records[0].name, '张三');
  assert.equal(result.records[0].department, '研发');
  assert.deepEqual(result.records[1].errors, ['姓名不能为空', '邮箱不能为空']);
  assert.equal(result.records[2].recordNumber, 3);
  assert.equal(result.records[3].name, '张\n\n三');
});

test('只有表头正常处理，三项统计为 0，下载结果仅含表头', () => {
  const result = validateCsvBuffer(
    readFileSync(new URL('./fixtures/header-only.csv', import.meta.url)),
  );
  assert.deepEqual(
    { total: result.totalCount, valid: result.validCount, invalid: result.invalidCount },
    { total: 0, valid: 0, invalid: 0 },
  );

  const validCsv = exportRecordsCsv(result.records, 'valid');
  const invalidCsv = exportRecordsCsv(result.records, 'invalid');
  assert.equal(parse(validCsv).length, 1);
  assert.deepEqual(parse(validCsv)[0], ['name', 'email', 'department']);
  assert.deepEqual(parse(invalidCsv)[0], [
    'record_number',
    'name',
    'email',
    'department',
    'errors',
  ]);
});

test('下载 CSV 正确转义逗号和引号，并包含全部错误原因', () => {
  const result = validateCsvBuffer(
    Buffer.from('name,email,department\n"赵,六",bad,"财""务"\n', 'utf8'),
  );
  const invalidRows = parse(exportRecordsCsv(result.records, 'invalid'));
  assert.deepEqual(invalidRows[1], [
    '1',
    '赵,六',
    'bad',
    '财"务',
    '邮箱格式不正确',
  ]);
});

test('空文件、纯空白文件、缺少必需列、表头大小写错误和损坏引号均被拒绝', () => {
  expectCsvError(Buffer.alloc(0), /文件为空/, 'EMPTY_FILE');
  expectCsvError('\r\n  \n\t\r\n', /文件为空/, 'EMPTY_FILE');
  expectCsvError('name,email\n张三,a@b.com\n', /缺少必需列：department/, 'MISSING_COLUMNS');
  expectCsvError('Name,email,department\n张三,a@b.com,研发\n', /缺少必需列：name/, 'MISSING_COLUMNS');
  expectCsvError('name,email,department\n"张三,a@b.com,研发\n', /未闭合的引号/, 'CSV_PARSE_ERROR');
  expectCsvError('name,email,department\n张三,a@b.com\n', /列的数量与表头不一致/, 'CSV_PARSE_ERROR');
});

test('非 UTF-8 编码被明确拒绝', () => {
  const gbkLike = Buffer.from([0xc3, 0x28, 0xa0, 0xa1]);
  expectCsvError(gbkLike, /UTF-8/, 'INVALID_ENCODING');
});

test('补充夹具 edge-cases.csv：统计与编号精确可复现', () => {
  const result = validateCsvBuffer(
    readFileSync(new URL('./fixtures/edge-cases.csv', import.meta.url)),
  );
  assert.equal(result.totalCount, 8);
  assert.equal(result.validCount, 3);
  assert.equal(result.invalidCount, 5);
  assert.deepEqual(
    result.records.filter((r) => r.valid).map((r) => r.recordNumber),
    [5, 7, 8],
  );
  assert.equal(result.records[4].email, 'DUP@Example.com');
  assert.deepEqual(result.records[5].errors, ['邮箱与第 5 条记录重复']);
  assert.equal(result.records[6].name, '钱七,实习');
  assert.equal(result.records[6].department, '研发,一组');
});

test('补充异常夹具 missing-department.csv 与 malformed-quotes.csv 返回明确中文原因', () => {
  expectCsvError(
    readFileSync(new URL('./fixtures/missing-department.csv', import.meta.url)),
    /缺少必需列：department/,
    'MISSING_COLUMNS',
  );
  expectCsvError(
    readFileSync(new URL('./fixtures/malformed-quotes.csv', import.meta.url)),
    /未闭合的引号/,
    'CSV_PARSE_ERROR',
  );
});
