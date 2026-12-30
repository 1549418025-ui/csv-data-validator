# AI_USAGE

## 工具与推进方式

- **工具**：TRAE CN（AI Coding Agent 模式，模型 Kimi-K3.2-Flash），包含代码生成、Shell 命令执行与浏览器子代理（`browser_use`）。未提交任何密钥、Token 或其他项目资料。
- **需求组织**：先让 AI 完整提取 `.doc` 题目，再把验收口径拆成可执行清单：规则优先级与去重顺序、空行 vs `,,`、失败不入历史、重启持久化、双 CSV 表头，以及测试 / README / Git 历史 / AI_USAGE 交付物。技术选型由 AI 提议、按题目边界收敛：用 Node 24 内置 `node:sqlite` 连接真实 SQLite，避免本机 Docker 未启动导致数据库不可用；先用纯函数和接口测试锁住核心规则，再做前端并联调。

## 关键真实交互与对应证据（3 段）

### 1）最初交代需求与先验证运行环境，不凭假设选数据库

**真实输入**：用户原话“帮我分析一下这个题目，按要求做好这个csv的数据校验台，并且按要求提交git，连接数据库”。

**AI 处理与核验**：AI 先检查本机 `docker info`（结果：`failed to connect to the docker API`，Docker Desktop 未运行）和运行时版本（`node -e` 实测 `node:sqlite` 返回 SQLite `3.53.4`），因此选择题目明确允许的 SQLite，而不是依赖未运行的外部服务。提取 `.doc` 时还遇到 Git Bash 下 emoji 文件名传给 `antiword` 乱码导致 `I can't open ...`；复制为 `/tmp/assignment.doc` 后成功提取全文。开发中没有用前端假数据，所有数据经 `/api/uploads` 入库，对应代码：
- `server/services/csv-validator.js`：无数据库副作用的解析/校验纯函数；
- `server/db.js`：SQLite 自动建表、事务插入及按时间倒序查询；
- `server/app.js`：先调用校验器，成功后调用 `database.saveUpload`，异常直接走中文错误响应。

### 2）把测试失败与真实报错喂回 AI，修正实现而非放宽断言

第一轮写测试后连续暴露出三类真实问题，AI 根据具体报错定位并保留为回归测试：

1. **列数不一致提示退化成英文**：测试期望 `/列的数量与表头不一致/`，实际收到 `CSV 无法解析：Invalid Record Length: expect 3, got 2 on line 2`。原因是实现只判断了猜测的 `CSV_RECORD_INCONSISTENT_COLUMNS`，而 `csv-parse` 实际错误码是 `CSV_RECORD_INCONSISTENT_FIELDS_LENGTH`。AI 在 `parseFriendlyError()` 同时匹配两者，并补齐引号位置错误的中文提示；随后测试通过。
2. **Supertest 附件流中断**：接口测试出现 `superagent: double callback bug` 与 `Error: Aborted`。AI 根据堆栈中的 `FormData` 流错误定位到测试写法 `.attach('file', 'name,email,department\n', 'header-only.csv')`——Superagent 会把字符串第二参数当成**磁盘文件路径**读取，导致流 ENOENT。改为 `Buffer.from(...)` 后请求正常完成。
3. **测试输入自身的列顺序和引号转义错误**：一处表头写成 `email,name,department`，测试行却按 `张三,邮箱` 顺序填写，导致正确记录被误判为邮箱格式错误；另一处测试数据 `财"务` 本身不是合法 CSV，改为合法转义 `"财""务"`。AI 修正测试输入但保留严格解析行为，未使用 `relax_quotes` 绕过规则。

修复后命令 `npm test` 实际输出：`tests 11, pass 11, fail 0`；安全审计发现 `csv-parse` 5.x 有 1 个中危公告后，AI 升级到修复版 `7.0.3`，重新跑通 11 项测试并确认 `npm audit` 为 `found 0 vulnerabilities`。

### 3）独立浏览器代理 + 服务真实重启验收，不只看单测绿灯

**真实验收指令（摘要）**：让独立浏览器代理打开 `http://localhost:3001`，通过文件选择器上传 `sample.csv` 和 `missing-department.csv`，验证统计、筛选、下载、失败提示与历史数量；随后由主流程调用停止工具终止 Node 进程，再用**同一个数据库文件**重启服务，开启新浏览器会话复验。

**真实返回证据**：
- 第一轮报告：`PASS`——“不合格”筛选仅显示 `#3（王五，邮箱与第1条记录重复）、#4（姓名不能为空）、#5（邮箱格式不正确）`；缺列上传提示中文失败且“历史列表仍显示共 1 次成功解析”；`header-only.csv` 显示 `0 / 0 / 0`。
- 停止并重启服务后第二轮报告：`PASS`——历史仍为 2 条且倒序，`sample.csv` 详情 6/3/3 且含“孙七,实习”，“合格”筛选仅显示 3 条，下载接口返回 HTTP 200。
- 自动化接口测试也在同一用例内执行 `database.close()` → 新建 `createApp({ databasePath })`，断言重启后的列表、详情 JSON 和下载文本与重启前深度相等（见 `tests/api.test.js`）。

![不合格筛选与错误原因](docs/screenshots/01-invalid-filter.png)

![服务重启后历史与详情恢复](docs/screenshots/02-history-after-restart.png)

## 最终复核结论

AI 生成代码后未直接交付，而是执行了：核心单元测试与接口测试（11/11 通过）、前端生产构建、完整 `npm audit`（0 漏洞）、两轮浏览器页面操作、两次完整停止/重启后端验证以及截图人工目检。所有必做功能均已实现，剩余边界约定已如实写入 `README.md` 第 8 节。
