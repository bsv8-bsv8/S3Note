# S3Note

纯前端 Markdown 笔记应用：使用 Keymaster Connect 加密正文，使用 AWS S3、Cloudflare R2 或 S3-compatible 对象存储保存 `.s3note` 文件。

## 开发

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

Storage Profile 的凭据明文只在页面内存中使用，持久化时通过当前 Keymaster session 加密；当前实现不会缓存文件列表、`.s3note` 内容或 Markdown 明文。S3Note 以配置的 `prefix` 为远端根目录，空 prefix 表示 bucket 根目录。目录 marker 使用尾随 `/` 的零字节对象，未知对象不会显示，也不会被文件夹操作搬动或删除。

部署时需在 bucket CORS 中允许当前页面 origin 的 GET、HEAD、PUT、DELETE 和 CopyObject 所需请求。第一版不提供离线编辑、后台同步、ETag 并发保护、全文搜索或全局 tag 索引；冲突语义是最后成功写入覆盖。

应用支持 direct 登录/resume 和 Keymaster appView 的 `connect.launch`；Profile catalog 仅保存不含凭据的摘要，Profile 连接信息通过当前 Connect session 加密后保存。S3 目录刷新失败不会被当作空目录，损坏或 owner 不匹配的 `.s3note` 只能删除，不能覆盖保存。

## 手工验收

准备一个可用的 Keymaster Connect，以及至少一个允许目标页面 origin 使用 GET、HEAD、PUT、DELETE 和 CopyObject 的 S3/R2/S3-compatible bucket。分别使用空 prefix 和非空 prefix 做一次验证：

1. 登录或从 Keymaster Open App 启动，新增 Profile，确认 probe 后才进入目录。
2. 新建空目录和笔记，编辑标题、tag、Markdown，保存后确认对象是单个 `application/vnd.s3note+json` 文件。
3. 刷新页面并 resume，从 S3 重新读取、打开并解密笔记；确认 tag、正文和时间正确。
4. 重命名/移动/删除笔记，移动文件夹，再删除空目录；确认重名、非空目录和未知对象会阻断危险操作。
5. 用错误凭据或临时禁用 List 权限验证：初次加载不能显示假空目录，已有目录刷新失败时仍保留屏幕并提示手工刷新。
6. 切换 Profile、移除本机 Profile、logout，并确认远端对象不被删除，页面不再保留旧目录或可用的明文凭据。

第一版不提供离线、后台同步、自动重试、全文搜索、全局 tag 索引或 ETag 并发保护；同一 key 的并发保存采用最后成功 PUT 为准。
