import 'dotenv/config';
import { resolve } from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT || 3001);
const databasePath = resolve(process.env.DATABASE_PATH || './data/csv-validator.db');
const app = createApp({ databasePath });

const server = app.listen(port, () => {
  console.log(`CSV 数据校验台已启动: http://localhost:${port}`);
  console.log(`SQLite 数据库: ${databasePath}`);
});

function shutdown(signal) {
  console.log(`收到 ${signal}，正在关闭服务...`);
  server.close(() => {
    app.locals.database.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
