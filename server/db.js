import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createDatabase(databasePath = './data/csv-validator.db') {
  const resolvedPath =
    databasePath === ':memory:' ? databasePath : resolve(databasePath);
  if (resolvedPath !== ':memory:') {
    mkdirSync(dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS uploads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_filename TEXT NOT NULL,
      created_at TEXT NOT NULL,
      total_count INTEGER NOT NULL CHECK (total_count >= 0),
      valid_count INTEGER NOT NULL CHECK (valid_count >= 0),
      invalid_count INTEGER NOT NULL CHECK (invalid_count >= 0),
      CHECK (total_count = valid_count + invalid_count)
    );

    CREATE TABLE IF NOT EXISTS records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      upload_id INTEGER NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
      record_number INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      department TEXT NOT NULL,
      is_valid INTEGER NOT NULL CHECK (is_valid IN (0, 1)),
      errors_json TEXT NOT NULL,
      UNIQUE (upload_id, record_number)
    );

    CREATE INDEX IF NOT EXISTS idx_uploads_created_at
      ON uploads(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_records_upload_id
      ON records(upload_id, record_number);
  `);

  const insertUpload = db.prepare(`
    INSERT INTO uploads (original_filename, created_at, total_count, valid_count, invalid_count)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertRecord = db.prepare(`
    INSERT INTO records (upload_id, record_number, name, email, department, is_valid, errors_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const selectUploads = db.prepare(`
    SELECT id, original_filename, created_at, total_count, valid_count, invalid_count
    FROM uploads
    ORDER BY created_at DESC, id DESC
  `);
  const selectUploadById = db.prepare(`
    SELECT id, original_filename, created_at, total_count, valid_count, invalid_count
    FROM uploads
    WHERE id = ?
  `);
  const selectRecordsByUploadId = db.prepare(`
    SELECT record_number, name, email, department, is_valid, errors_json
    FROM records
    WHERE upload_id = ?
    ORDER BY record_number ASC
  `);

  function mapSummary(row) {
    return {
      id: row.id,
      filename: row.original_filename,
      createdAt: row.created_at,
      totalCount: row.total_count,
      validCount: row.valid_count,
      invalidCount: row.invalid_count,
    };
  }

  function getUpload(id) {
    const summary = selectUploadById.get(id);
    if (!summary) return null;
    const records = selectRecordsByUploadId.all(id).map((row) => ({
      recordNumber: row.record_number,
      name: row.name,
      email: row.email,
      department: row.department,
      valid: row.is_valid === 1,
      errors: JSON.parse(row.errors_json),
    }));
    return { ...mapSummary(summary), records };
  }

  return {
    saveUpload({ filename, validation }) {
      const createdAt = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = insertUpload.run(
          filename,
          createdAt,
          validation.totalCount,
          validation.validCount,
          validation.invalidCount,
        );
        const uploadId = Number(result.lastInsertRowid);
        for (const record of validation.records) {
          insertRecord.run(
            uploadId,
            record.recordNumber,
            record.name,
            record.email,
            record.department,
            record.valid ? 1 : 0,
            JSON.stringify(record.errors),
          );
        }
        db.exec('COMMIT');
        return uploadId;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    listUploads() {
      return selectUploads.all().map(mapSummary);
    },

    getUpload,

    health() {
      const row = db.prepare('SELECT sqlite_version() AS version').get();
      return { status: 'ok', database: 'sqlite', sqliteVersion: row.version };
    },

    close() {
      db.close();
    },
  };
}
