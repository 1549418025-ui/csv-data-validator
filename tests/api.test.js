import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'csv-parse/sync';
import request from 'supertest';
import { createApp } from '../server/app.js';

const sampleBuffer = readFileSync(new URL('../sample.csv', import.meta.url));

test('主要接口：上传、统计筛选数据、下载、失败不落库、倒序历史及服务重启持久化', async (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), 'csv-validator-test-'));
  const dbPath = join(tempDir, 'nested', 'history.db');
  let app = createApp({ databasePath: dbPath });

  t.after(() => {
    app.locals.database.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  const health = await request(app).get('/api/health').expect(200);
  assert.equal(health.body.database, 'sqlite');

  const sampleUpload = await request(app)
    .post('/api/uploads')
    .attach('file', sampleBuffer, '人员验收样例.csv')
    .expect(201);

  assert.equal(sampleUpload.body.filename, '人员验收样例.csv');
  assert.equal(sampleUpload.body.totalCount, 6);
  assert.equal(sampleUpload.body.validCount, 3);
  assert.equal(sampleUpload.body.invalidCount, 3);
  const sampleId = sampleUpload.body.id;

  const validDownload = await request(app)
    .get(`/api/uploads/${sampleId}/download/valid`)
    .expect(200)
    .expect('Content-Type', /text\/csv/)
    .expect('Content-Disposition', 'attachment; filename="valid.csv"');
  const validRows = parse(validDownload.text);
  assert.deepEqual(validRows[0], ['name', 'email', 'department']);
  assert.equal(validRows.length, 4);
  assert.deepEqual(validRows[3], ['孙七,实习', 'sunqi@example.com', '研发']);

  const invalidDownload = await request(app)
    .get(`/api/uploads/${sampleId}/download/invalid`)
    .expect(200);
  const invalidRows = parse(invalidDownload.text);
  assert.equal(invalidRows.length, 4);
  assert.deepEqual(invalidRows.slice(1).map((row) => row[0]), ['3', '4', '5']);
  assert.match(invalidRows[1][4], /邮箱.*重复/);

  // 空文件、缺列、CSV 语法错误都不能生成历史记录。
  await request(app).post('/api/uploads').expect(400);
  await request(app)
    .post('/api/uploads')
    .attach('file', Buffer.alloc(0), 'empty.csv')
    .expect(422)
    .expect((res) => assert.match(res.body.message, /文件为空/));
  await request(app)
    .post('/api/uploads')
    .attach('file', Buffer.from('name,email\n张三,a@b.com\n'), 'missing.csv')
    .expect(422);
  await request(app)
    .post('/api/uploads')
    .attach('file', Buffer.from('name,email,department\n"张三,a@b.com,研发\n'), 'broken.csv')
    .expect(422);
  await request(app)
    .post('/api/uploads')
    .attach('file', sampleBuffer, 'notes.txt')
    .expect(400);

  const onlyHeaderUpload = await request(app)
    .post('/api/uploads')
    .attach('file', Buffer.from('name,email,department\n', 'utf8'), 'header-only.csv')
    .expect(201);
  assert.equal(onlyHeaderUpload.body.totalCount, 0);
  const emptyExport = await request(app)
    .get(`/api/uploads/${onlyHeaderUpload.body.id}/download/valid`)
    .expect(200);
  assert.deepEqual(parse(emptyExport.text), [['name', 'email', 'department']]);

  const historyBeforeRestart = await request(app).get('/api/uploads').expect(200);
  assert.equal(historyBeforeRestart.body.items.length, 2);
  assert.equal(historyBeforeRestart.body.items[0].id, onlyHeaderUpload.body.id);
  assert.equal(historyBeforeRestart.body.items[1].id, sampleId);

  await request(app).get(`/api/uploads/${sampleId + 999}`).expect(404);
  await request(app).get('/api/uploads/not-a-number').expect(400);
  await request(app).get(`/api/uploads/${sampleId}/download/other`).expect(400);

  // 模拟完整停止并重新创建服务实例，复用同一个 SQLite 文件。
  app.locals.database.close();
  app = createApp({ databasePath: dbPath });

  const historyAfterRestart = await request(app).get('/api/uploads').expect(200);
  assert.deepEqual(historyAfterRestart.body, historyBeforeRestart.body);

  const detailAfterRestart = await request(app)
    .get(`/api/uploads/${sampleId}`)
    .expect(200);
  assert.deepEqual(detailAfterRestart.body, sampleUpload.body);

  const downloadAfterRestart = await request(app)
    .get(`/api/uploads/${sampleId}/download/valid`)
    .expect(200);
  assert.equal(downloadAfterRestart.text, validDownload.text);
});
