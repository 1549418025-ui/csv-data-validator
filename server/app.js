import express from 'express';
import multer from 'multer';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import {
  CsvValidationError,
  validateCsvBuffer,
} from './services/csv-validator.js';
import { exportRecordsCsv } from './services/csv-exporter.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = resolve(__dirname, '../dist');
const MAX_FILE_SIZE = 5 * 1024 * 1024;

function decodeOriginalFilename(rawName) {
  const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? rawName : decoded;
}

function parseUploadId(rawId) {
  if (!/^\d+$/.test(rawId)) return null;
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function createApp({ databasePath = './data/csv-validator.db', distDir = DEFAULT_DIST_DIR } = {}) {
  const database = createDatabase(databasePath);
  const app = express();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  });

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json(database.health());
  });

  app.get('/api/uploads', (_req, res, next) => {
    try {
      res.json({ items: database.listUploads() });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/uploads', (req, res, next) => {
    upload.single('file')(req, res, (uploadError) => {
      if (uploadError) {
        if (uploadError.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ message: '文件过大，单个 CSV 文件不能超过 5MB。' });
        }
        return res.status(400).json({ message: '文件上传失败：请一次只上传一个 CSV 文件。' });
      }

      if (!req.file || !req.file.buffer.length) {
        return res.status(400).json({
          message: req.file
            ? '文件为空，请选择包含内容的 CSV 文件。'
            : '请先选择要上传的 CSV 文件。',
        });
      }

      const filename = decodeOriginalFilename(req.file.originalname || 'upload.csv');
      if (!filename.toLowerCase().endsWith('.csv')) {
        return res.status(400).json({ message: '文件格式不正确，请上传扩展名为 .csv 的文件。' });
      }

      try {
        // 先完成解析与校验，成功后才进入数据库事务，失败不会生成历史。
        const validation = validateCsvBuffer(req.file.buffer);
        const uploadId = database.saveUpload({ filename, validation });
        return res.status(201).json(database.getUpload(uploadId));
      } catch (error) {
        return next(error);
      }
    });
  });

  app.get('/api/uploads/:id', (req, res, next) => {
    const id = parseUploadId(req.params.id);
    if (!id) return res.status(400).json({ message: '历史记录 ID 无效。' });
    try {
      const item = database.getUpload(id);
      if (!item) return res.status(404).json({ message: '未找到该历史记录，可能已被清理。' });
      return res.json(item);
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/uploads/:id/download/:kind', (req, res, next) => {
    const id = parseUploadId(req.params.id);
    if (!id) return res.status(400).json({ message: '历史记录 ID 无效。' });
    const { kind } = req.params;
    if (kind !== 'valid' && kind !== 'invalid') {
      return res.status(400).json({ message: '下载类型仅支持 valid 或 invalid。' });
    }
    try {
      const item = database.getUpload(id);
      if (!item) return res.status(404).json({ message: '未找到该历史记录，无法下载结果。' });
      const csv = exportRecordsCsv(item.records, kind);
      const filename = `${kind}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(csv);
    } catch (error) {
      return next(error);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: '接口不存在。' });
  });

  if (existsSync(resolve(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(resolve(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .type('text/plain; charset=utf-8')
        .send('后端服务已启动。前端尚未构建，请执行 npm run build，或在开发模式访问 Vite 地址。');
    });
  }

  app.use((error, _req, res, _next) => {
    if (error instanceof CsvValidationError) {
      return res.status(error.status).json({ code: error.code, message: error.message });
    }
    console.error('[server error]', error);
    return res.status(500).json({ message: '服务器处理失败，请稍后重试。' });
  });

  app.locals.database = database;
  return app;
}
