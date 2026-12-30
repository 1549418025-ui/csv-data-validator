# CSV 数据校验台

公开仓库：https://github.com/1549418025-ui/csv-data-validator

面向本地单用户场景的 CSV 人员名单校验 Web 应用：前端通过真实 HTTP 接口上传文件，后端按规则解析、校验并持久化到 **SQLite**，支持统计筛选、下载 `valid.csv` / `invalid.csv`、查看倒序历史与历史详情，并在刷新页面、停止及重启服务后继续使用。

## 1. 环境版本

- **Node.js >= 24.0.0**（本项目使用 Node 24 内置 `node:sqlite` 连接真实 SQLite 数据库，无需编译原生扩展，也无需单独安装 MySQL/PostgreSQL 服务）
- npm（实测 11.19.1）
- 实测运行时：Windows 11 + Node.js **24.22.1** + SQLite **3.53.4**
- 主要依赖：Express 4、multer 2、csv-parse 7、csv-stringify 6、React 18、Vite 6、lucide-react

## 2. 安装与启动

### 方式 A：Windows 一键启动（推荐）

双击根目录 `start.bat`。脚本会自动完成：首次缺少依赖时执行 `npm install`、构建前端、2 秒后打开浏览器访问 `http://localhost:3001` 并启动后端服务。全程无需手动输入命令。

### 方式 B：从全新克隆仓库启动（命令行）

```bash
npm install
npm run build
npm start
```

- 前端与后端统一访问地址：**http://localhost:3001**
- 数据库初始化：**无需手动执行 SQL**。首次启动时自动创建 `data/` 目录、SQLite 数据库文件及 `uploads`、`records` 两张表和索引（`CREATE TABLE IF NOT EXISTS`）。
- 默认数据库文件：`./data/csv-validator.db`。关闭终端或按 `Ctrl+C` 停止服务后，数据库文件仍保留；再次执行 `npm start` 会加载原历史数据。

### 开发模式（前后端热更新）

```bash
npm run dev
```

- Vite 前端开发地址：**http://localhost:5173**（自动将 `/api` 代理到 3001）
- 后端接口地址：`http://localhost:3001`

### 配置示例

默认配置即可本地运行；如需修改端口或数据库位置，将 `.env.example` 复制为 `.env`：

```bash
# macOS / Linux / Git Bash
cp .env.example .env
```

```dotenv
PORT=3001
DATABASE_PATH=./data/csv-validator.db
```

## 3. 数据库说明

后端通过 `DatabaseSync` 建立真实文件数据库连接，每次启动开启外键约束并自动建表；每次上传的汇总和明细在 **同一个 `BEGIN IMMEDIATE` 事务** 中写入，避免出现“有汇总无明细”的半提交数据。

| 表 | 主要字段 | 说明 |
| --- | --- | --- |
| `uploads` | `id`、`original_filename`、`created_at`、`total_count`、`valid_count`、`invalid_count` | 每次**成功解析并校验**的上传汇总；含约束 `total_count = valid_count + invalid_count` |
| `records` | `id`、`upload_id`、`record_number`、`name`、`email`、`department`、`is_valid`、`errors_json` | 每条记录清理后的三列、序号、合格标记和全部错误原因；通过外键关联 `uploads.id` |

历史按 `created_at DESC, id DESC` 排序。详情与下载均从数据库读取，不依赖内存状态或原始临时文件，因此服务重启后仍可查看和重新下载。可用以下命令直接检查数据库内容：

```bash
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/csv-validator.db');console.table(db.prepare('SELECT * FROM uploads').all());db.close();"
```

## 4. 功能与接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 检查后端与 SQLite 连接，返回 SQLite 版本 |
| `POST` | `/api/uploads` | `multipart/form-data` 上传，字段名 `file`；成功返回 201 及完整上传详情 |
| `GET` | `/api/uploads` | 历史列表，按时间倒序返回文件名、时间和统计值 |
| `GET` | `/api/uploads/:id` | 获取单次历史详情及全部清理后记录 |
| `GET` | `/api/uploads/:id/download/valid` | 下载 `valid.csv`，仅合格记录三列并保留表头 |
| `GET` | `/api/uploads/:id/download/invalid` | 下载 `invalid.csv`，含不合格记录三列、序号和全部错误原因 |

错误约定：未选文件或非 `.csv` 扩展名返回 400；文件超过 5MB 返回 413；空文件（0 字节或纯空白行）、非 UTF-8 编码、缺必需列、重复必需列、CSV 引号/列数无法解析返回 422；所有失败响应均为 `{ "message": "中文可理解原因", "code": "..." }`，且**不会写入历史表**。

## 5. 校验规则与实现约定

1. **编码与表头**：严格按 UTF-8 解码，允许并剥离 BOM。表头单元格同样先做首尾去空白，再按精确名称匹配 `name`、`email`、`department`（大小写敏感，例如 `Email` 不算 `email`）；缺少必需列或必需列重复均拒绝处理。额外非必需列允许存在但不参与校验。
2. **空行识别**：用引号状态机过滤**引号之外**的空行和纯空白物理行，因此引号字段内部的多行内容会被保留；`,,`、`  ,  ,  ` 属于数据行，不会被忽略。列数与表头不一致的记录按 CSV 结构异常拒绝并给出明确提示。
3. **字段清洗**：`name`、`email`、`department` 均去除首尾空白；部门允许为空；输出与下载均使用清洗后的内容，邮箱原大小写保留。
4. **必填与格式顺序**：先判姓名必填、邮箱必填；邮箱非空时才运行 `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`。邮箱为空只报“邮箱不能为空”；姓名与邮箱同时有问题时返回全部错误。
5. **去重规则**：只将此前必填与格式均合格的记录纳入邮箱索引，按 `email.toLowerCase()` 比较；首条合格记录保留，后续重复记录判为不合格并给出首次出现的记录序号（如 `邮箱与第 1 条记录重复`）。此前不合格记录不占用邮箱。
6. **记录序号与统计**：表头后第一条非空数据记录序号为 1，连续递增；满足 `总记录数 = 合格数 + 不合格数`。
7. **下载格式**：UTF-8（无 BOM）、标准 CSV 转义（逗号、双引号、换行）、CRLF 换行。
   - `valid.csv` 表头：`name,email,department`
   - `invalid.csv` 表头：`record_number,name,email,department,errors`，多个错误原因用中文分号 `；` 连接，记录序号对应原文件中的非空数据记录序号。
   - 只有表头的文件可正常上传，统计为 `0 / 0 / 0`，两个下载文件均只含对应表头。

## 6. 自动化测试与测试数据

### 执行命令

```bash
npm test
```

无需单独启动服务，测试通过 `supertest` 调用真实 Express 应用，并在系统临时目录创建独立 SQLite 数据库，测试结束后自动清理，不污染开发数据。

### 样例与测试夹具

| 文件 | 预期结果 |
| --- | --- |
| `sample.csv`（同时复制在 `public/sample.csv` 供页面下载） | 6 条，合格 3（#1、#2、#6），不合格 3（#3 重复、#4 姓名空、#5 邮箱格式错），#6 姓名保留 `孙七,实习` |
| `tests/fixtures/header-only.csv` | 正常处理，`0 / 0 / 0`，下载仅有表头 |
| `tests/fixtures/edge-cases.csv` | 8 条，合格 3（#5、#7、#8），不合格 5；覆盖多错误、纯空白字段行、缺邮箱、大小写重复、引号内逗号、前序失败不占邮箱 |
| `tests/fixtures/missing-department.csv` | 422，提示缺少必需列 `department`，不产生历史 |
| `tests/fixtures/malformed-quotes.csv` | 422，提示未闭合引号，不产生历史 |

自动化测试还覆盖：BOM、CRLF、物理空白行与引号内空行区别、非 UTF-8 字节、非标准引号与列数不一致、CSV 导出逗号/双引号转义、中文文件名上传、失败不落库、历史倒序、404/400 参数错误，以及**关闭数据库连接并重新创建服务实例后，历史列表、详情和下载结果与重启前完全一致**。

### 实际运行结果（2026-12-30，Windows 11 / Node 24.22.1）

`npm test`：

```text
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1609.6261
```

`npm run build`：Vite 构建成功（`✓ built`，产物输出至 `dist/`）。  
`npm audit`：`found 0 vulnerabilities`。

## 7. 手动页面验收记录

已通过浏览器在真实页面上完整走通以下流程（服务运行于 http://localhost:3001）：

1. 上传 `sample.csv` → 显示总计 6 / 合格 3 / 不合格 3，处理提示明确；筛选“不合格”仅显示 #3、#4、#5 及对应错误原因，切回“全部”恢复 6 条；点击两个下载按钮均成功请求并返回 CSV 附件。
2. 上传 `missing-department.csv` → 页面展示“缺少必需列：department……”中文失败原因，历史列表仍为 1 次成功解析。
3. 上传 `header-only.csv` → 统计显示 `0 / 0 / 0`；点击历史中 `sample.csv` 可恢复 6/3/3 详情。
4. **完全停止后端进程并重新启动**，复用原 SQLite 文件 → 浏览器重新打开页面，SQLite 显示已连接，倒序历史仍是 2 条（`header-only.csv`、`sample.csv`），`sample.csv` 详情包含 `孙七,实习`，“合格”筛选只显示 #1、#2、#6，下载接口返回 HTTP 200。自动化测试中也独立执行了重启持久化断言。

验收截图：

- 不合格筛选与错误原因：[`docs/screenshots/01-invalid-filter.png`](docs/screenshots/01-invalid-filter.png)
- 服务重启后恢复历史与详情：[`docs/screenshots/02-history-after-restart.png`](docs/screenshots/02-history-after-restart.png)

## 8. 完成情况、实际耗时与已知问题

- **实际耗时**：约 **25 分钟**（2026-12-30 约 09:58–10:24，Asia/Shanghai；AI 协作完成需求拆解、后端/数据库/前端实现、测试编写与报错修复、两轮浏览器验收、服务重启验证和文档整理）。
- **完成情况**：题目第 2～4 节要求的上传、后端校验、统计与筛选、两类下载、SQLite 持久化历史、异常处理、自动化测试、页面完整验收、样例与 README / AI_USAGE **全部完成**；核心必做项无未完成项。
- **已知边界与约定**：
  - 非标准 CSV 写法（如未加引号字段中间夹英文双引号、数据行列数与表头不一致）会被严格解析器判为 CSV 解析失败，而不是当作合法字段值。
  - 浏览器对重复下载的同名文件可能自动命名为 `valid (1).csv`，首次服务端下发的文件名固定为 `valid.csv` / `invalid.csv`。
  - 按题目“本地单用户、≤1000 条记录、无需登录权限”范围设计，未增加用户体系、云端部署和历史删除功能；记录量大到数万条时可再补充分页，非本次验收必需。
  - 本地 Git 提交身份配置在仓库级（不影响全局配置），可在推送前按个人账号修改。

## 9. 目录与 Git 历史

```text
server/
  index.js                  # 服务入口、优雅关闭
  app.js                    # Express 路由、上传与错误映射、静态托管 dist
  db.js                     # SQLite 连接、自动建表、事务写入与查询
  services/
    csv-validator.js        # 纯函数 CSV 解析与校验规则
    csv-exporter.js         # valid / invalid CSV 序列化
src/                        # React 页面与样式
tests/                      # 核心规则测试、接口与重启持久化测试、补充夹具
docs/screenshots/           # 真实页面验收截图
sample.csv                  # 统一验收样例
start.bat                   # Windows 一键构建并启动脚本
AI_USAGE.md                 # AI 协作与核验记录
```

仓库按“后端核心与接口 → 前端与扩充测试 → 文档与验收材料”拆分为常规 Conventional Commit 提交，可通过 `git log --oneline` 查看完整历史。
