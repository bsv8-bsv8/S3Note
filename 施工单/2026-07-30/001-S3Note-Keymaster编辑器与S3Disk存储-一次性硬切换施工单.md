# S3Note：Keymaster 编辑器与 S3Disk 存储一次性硬切换施工单

## 1. 本单目的、施工缘由与硬切换定义

本单一次性把当前近乎空白的 S3Note 仓库建设成一个纯前端 S3 Markdown 笔记应用。

### 1.1 简述缘由

- `KeymasterConnectNotesDemo` 已经形成满意的 Markdown 编辑器、页面结构、Connect session 和 Cipher 工作流，没有理由重新实现；
- `S3Disk` 已经反复迭代出多 Storage Profile、加密凭据、provider registry、统一 `ObjectStore` 和 S3 路径规则，没有理由再写一套 S3 client；
- S3Note 的真正工作只是把“编辑器里的 note”编码成一个 `.s3note` 文件，并通过 `ObjectStore` 放到真实字符串目录；
- 第一版先以真实 S3 为唯一真值，不引入 `.index.data`、本地文件列表缓存、ETag 协调和全文索引，用真实运行结果判断未来是否需要优化。

### 1.2 一次性硬切换

本单不是分阶段增加一个“S3 模式”。

完成后只能存在以下最终路径：

```text
目录读取     → S3 ObjectStore
笔记读取     → S3 ObjectStore GET
笔记保存     → Keymaster 加密 → S3 ObjectStore PUT
目录和文件操作 → S3 ObjectStore
```

不得保留：

```text
localStorage notes 模式
S3 / local 双写模式
本地优先、后台同步模式
运行时开关选择旧存储或 S3
旧 StoredNotesSpace 兼容层
```

### 1.3 参考真值

施工、联调和验收以下代码为准：

- 编辑器参考：
  - `/home/david/Workspaces/KeymasterConnectNotesDemo/src/App.tsx`
  - `/home/david/Workspaces/KeymasterConnectNotesDemo/src/components/`
  - `/home/david/Workspaces/KeymasterConnectNotesDemo/src/lib/connectClient.ts`
  - `/home/david/Workspaces/KeymasterConnectNotesDemo/src/lib/popupSessionClient.ts`
  - `/home/david/Workspaces/KeymasterConnectNotesDemo/src/lib/keymaster.ts`
  - `/home/david/Workspaces/KeymasterConnectNotesDemo/src/lib/notes.ts`
- S3 参考：
  - `/home/david/Workspaces/S3Disk/src/lib/storageTypes.ts`
  - `/home/david/Workspaces/S3Disk/src/lib/s3ObjectStore.ts`
  - `/home/david/Workspaces/S3Disk/src/lib/storageProvider.ts`
  - `/home/david/Workspaces/S3Disk/src/lib/storageProfile.ts`
  - `/home/david/Workspaces/S3Disk/src/lib/sealedStorageConfig.ts`
  - `/home/david/Workspaces/S3Disk/src/lib/objectPath.ts`
  - `/home/david/Workspaces/S3Disk/src/lib/providers/`
- 本仓库稳定需求：
  - `docs/需求文档.md`

发生冲突时以 `docs/需求文档.md` 对第一版范围的定义为最终准则。

## 2. 最终成果

本单完成后必须具备：

1. Keymaster direct/appView 登录、resume、logout；
2. 多 Storage Profile；
3. AWS S3、Cloudflare R2、S3-compatible；
4. prefix 可为空；
5. 完整 S3 笔记目录树；
6. `.s3note` 自包含文件；
7. Markdown 加密保存与解密打开；
8. title 和 tag 编辑；
9. 文件名搜索；
10. 新建、删除、移动、重命名笔记；
11. 新建和删除空目录；
12. 文件夹移动、重命名；
13. 手工刷新 S3；
14. 错误后保留草稿并可重新操作。

第一版不要求全局 tag、全文搜索、离线或并发冲突保护。

## 3. 固定数据模型

### 3.1 S3 key

```text
<connection.prefix><folder segments><title>.s3note
```

例如：

```text
notes/工作/项目A/设计方案.s3note
```

prefix 不得自动追加：

- ownerPublicKeyHex；
- `owners/`；
- `.s3note/`；
- profile ID；
- 应用版本。

用户配置什么 prefix，就在该 prefix 下维护真实目录。

### 3.2 `.s3note`

```ts
interface S3NoteFileV1 {
  v: 1;
  format: "s3note";
  info: {
    tags: string[];
    createdAt: number;
    updatedAt: number;
    encryptedByPublicKeyHex: string;
  };
  cipher: {
    contentType: "keymaster.notes.markdown.v1";
    nonceBase64: string;
    cipherbytesBase64: string;
  };
}
```

固定要求：

- JSON UTF-8；
- Content-Type 为 `application/vnd.s3note+json`；
- info 与 cipher 在同一个文件；
- title / folder 只来自 key；
- tag 使用现有 `normalizeTags()`；
- Markdown 必须先经现有 `cipher.encrypt`；
- 不落 BlockNote JSON；
- 不增加业务 revision、ETag、commitId 或旁路 info 文件。

### 3.3 运行时列表实体

运行时可以为现有组件构造适配实体，但真值必须是路径：

```ts
interface S3NoteFolderEntry {
  kind: "folder";
  id: string;        // relative prefix，例如 "工作/项目A/"
  parentId: string | null;
  title: string;     // 最后一个路径段
}

interface S3NoteListEntry {
  kind: "note";
  id: string;        // relative key，例如 "工作/项目A/方案.s3note"
  folderId: string | null;
  title: string;     // 去掉 .s3note 后缀
  size: number;
  lastModified: string | null;
}
```

目录列表实体不得假装已经拥有 tag、createdAt、cipher 或 Markdown。它们只在 GET 文件后存在。

## 4. 不能怎么做

### 4.1 不能另造第三套系统

- 不能重新写 Markdown 编辑器；
- 不能重新写 Connect transport；
- 不能同时保留 S3Disk 和 NotesDemo 两套 popup client；
- 不能绕开 `ObjectStore` 让 React 组件直接调用 AWS SDK；
- 不能复制 S3Disk 的网盘工作区替代 Notes 工作区；
- 不能通过跨仓库源码 import、绝对路径 import 或 symlink 运行；需要的代码必须落入本仓库。

### 4.2 不能增加第一版外功能

- 不能创建 `.index.data`；
- 不能在 localStorage / IndexedDB 缓存文件列表；
- 不能缓存 `.s3note`；
- 不能缓存 Markdown 明文；
- 不能实现全局 tag 过滤；
- 不能实现全文搜索；
- 不能增加 ETag 条件保存；
- 不能增加多应用 revision 协议；
- 不能实现定时同步、自动刷新、后台队列或自动重试；
- 不能实现回收站、版本历史、协作编辑或离线编辑；
- 不能自动迁移 `KeymasterConnectNotesDemo` 的 localStorage notes；
- 不能创建明文 `.md` 文件或独立 `.meta` 文件。

### 4.3 不能破坏安全边界

- 不能把 Access Key ID、Secret Access Key、Markdown、nonce、cipherbytes 写入日志；
- 不能把 Storage Profile secret 明文持久化；
- 不能在 logout、profile 切换或页面卸载后保留可用的 store；
- 不能为解决 CORS 增加后端代理、Worker 或公共 bucket；
- 不能把 profile 移除实现成远端 prefix 删除；
- 不能把原“删除当前本地数据”按钮改成递归删除 S3。

## 5. 文件级施工清单

以下文件名为最终建议结构。施工允许在不改变责任边界的前提下调整纯测试文件名，但不得把新职责重新堆回一个巨型 `App.tsx`。

### 5.1 项目骨架

| 文件 | 操作 | 责任 |
| --- | --- | --- |
| `package.json` | 新建 | 以 KeymasterConnectNotesDemo 依赖为基线，加入 S3Disk 已使用的 AWS SDK；保留 typecheck/build/test scripts。不得顺便升级 BlockNote/React。 |
| `package-lock.json` | 新建 | 与 package.json 一致的锁文件，不手工拼接两个项目锁文件。 |
| `vite.config.ts` | 新建 | 沿用 KeymasterConnectNotesDemo 构建入口；只加入测试或版本信息所需最小配置。 |
| `tsconfig.json` | 新建 | 沿用编辑器项目 TypeScript 严格度。 |
| `index.html` | 新建 | S3Note 应用入口，不注入凭据环境变量。 |
| `src/main.tsx` | 新建 | React 挂载。 |
| `src/styles.css` | 新建并整合 | 以 NotesDemo 视觉为主，只移植 S3Disk Storage Profile 配置样式；不把页面改造成网盘 UI。 |
| `README.md` | 更新 | 产品定位、运行、S3 CORS、provider、prefix、无缓存/无索引/无并发保护和手测步骤。 |

### 5.2 Keymaster 与编辑器

| 文件 | 操作 | 责任 |
| --- | --- | --- |
| `src/App.tsx` | 从 NotesDemo 移植后硬切换 | 保留 connect/editor 状态机；删除 local notes 持久层编排；接入 Storage Profile、ObjectStore 和 S3 repository。 |
| `src/lib/connectClient.ts` | 从 NotesDemo 移植 | direct/appView transport，不采用 S3Disk 的第二份 connect client。 |
| `src/lib/popupSessionClient.ts` | 从 NotesDemo 移植 | popup session、多 pending、cancel 和连接状态。 |
| `src/lib/protocol.ts` | 从 NotesDemo 移植 | 现有公开协议类型。 |
| `src/lib/keymaster.ts` | 从 NotesDemo 移植 | connect/cipher 构包与结果解析。 |
| `src/lib/binary.ts`、`src/lib/encoding.ts` | 从 NotesDemo 移植 | binary/base64/UTF-8 辅助；与 S3Disk 移植代码在此收口，禁止保留重复实现。 |
| `src/lib/notes.ts` | 更新 | 保留 tag/title/draft 规则；删除 StoredNoteRecord 对 localStorage cipher 容器的假设，增加或引用 S3NoteFile 类型。 |
| `src/lib/path.ts` | 替换为路径适配 | 不再以 UUID parentId 容器为真值；树由 S3 relative key/prefix 派生。 |
| `src/lib/storage.ts` | 删除旧 notes 职责 | 不得保留 `loadOwnerSpace/saveOwnerSpace/putNote` 等本地 notes API；connect session hint 可拆到独立文件保留。 |
| `src/lib/connectSessionStorage.ts` | 新建 | 从原 storage.ts 收口最小 connect session hint；不包含 notes 数据。 |
| `src/lib/sidebarState.ts` | 更新 | 只持久化展开路径；加载后与刚从 S3 得到的目录取交集。 |
| `src/lib/theme.ts`、`src/i18n/*` | 从 NotesDemo 移植并更新 | 保留主题/语言，增加 S3/Profile/文件格式错误文案。 |
| `src/components/*` | 从 NotesDemo 移植并按下表调整 | 保留编辑器、工具条、锁屏、弹层和侧栏体验。 |

组件调整：

| 文件 | 操作 | 责任 |
| --- | --- | --- |
| `src/components/NotesSidebar.tsx` | 更新 | 使用路径 ID；移除全局 tag 过滤 UI；增加手工刷新；保留目录树、右键、拖拽和窄屏行为。 |
| `src/components/SearchResultsPanel.tsx` | 更新 | 只按文件名和路径搜索，不读取 tag/正文。 |
| `src/components/DocumentToolbar.tsx` | 保留并更新 | 保留 TagInput、状态、保存、放弃、删除；状态改为 S3 对象/文件格式信息。 |
| `src/components/NoteEditor.tsx`、`EditorFormattingToolbar.tsx`、`TagInput.tsx` | 移植 | 不改 Markdown 编辑核心和 tag 编辑体验。 |
| `src/components/ConnectStatus.tsx` | 更新 | 增加激活 Storage Profile/bucket/prefix 摘要与 profile 管理入口；移除“删除当前本地 notes 数据”。 |
| `src/components/StorageProfilePanel.tsx` | 新建 | 按 S3Disk provider registry 渲染 profile catalog、添加、编辑、切换和移除；不持有 ObjectStore 业务。 |
| `src/components/LockScreen.tsx`、`AppViewLaunchShell.tsx`、各对话框 | 移植 | 保持现有 connect 与保存阻断行为。 |

### 5.3 S3Disk 存储框架

| 文件 | 操作 | 责任 |
| --- | --- | --- |
| `src/lib/storageTypes.ts` | 从 S3Disk 移植并最小扩展 | 保留 Provider/Profile/ObjectStore 类型；只为 S3Note 新增 `copyObject`，不得增加索引/缓存接口。 |
| `src/lib/objectPath.ts` | 从 S3Disk 原样移植 | prefix、name、relative path 校验单真值。 |
| `src/lib/s3ObjectStore.ts` | 从 S3Disk 移植并扩展 | 保留分页、marker、GET/PUT/DELETE/probe/tree iterator；用 `CopyObjectCommand` 实现同 bucket copy。 |
| `src/lib/storageProvider.ts` | 从 S3Disk 移植 | provider registry 和字段描述。 |
| `src/lib/storageProfile.ts` | 从 S3Disk 移植 | profile/catalog/schema/prefix 归一。 |
| `src/lib/sealedStorageConfig.ts` | 从 S3Disk 适配 | 保留“明文 catalog + 每 profile 密文记录 + 内存解密”行为；接到 NotesDemo cipher gateway；本地 key 和 content type 使用 S3Note namespace。 |
| `src/lib/providers/awsS3.ts` | 从 S3Disk 移植 | AWS S3 client。 |
| `src/lib/providers/cloudflareR2.ts` | 从 S3Disk 移植 | Cloudflare R2 client。 |
| `src/lib/providers/s3Compatible.ts` | 从 S3Disk 移植 | HTTPS endpoint 和 forcePathStyle。 |

明确不移植：

- S3Disk `App.tsx` 网盘 UI；
- S3Disk 的 connect/session 另一套实现；
- 目录上传/流式目录下载 UI；
- 本地文件系统写入；
- 普通任意文件上传。

### 5.4 S3Note 新增薄层

| 文件 | 操作 | 责任 |
| --- | --- | --- |
| `src/lib/s3NoteFile.ts` | 新建 | `S3NoteFileV1` schema、严格解析、JSON 编码、File 构造、owner/content type/base64 校验。不得读写 S3。 |
| `src/lib/s3NoteTree.ts` | 新建 | 消费 `TreeObjectEntry`，识别 `.s3note`、marker、unknown，按字符串路径构建目录树和未知对象集合。 |
| `src/lib/s3NoteRepository.ts` | 新建 | `listTree/open/save/delete/createFolder/deleteEmptyFolder/moveNote/moveFolder`；只通过 ObjectStore；不含 React/Keymaster transport。 |
| `src/lib/s3NoteErrors.ts` | 可新建 | 稳定错误码到 UI 行为的收口；若规模很小可与 repository 同文件，不得建立通用错误框架。 |

Repository 只负责 S3 I/O 和路径操作。正文加解密继续由 App 通过现有 Keymaster client 执行，不能把 popup session 塞进 repository。

### 5.5 测试

| 文件 | 操作 | 责任 |
| --- | --- | --- |
| `src/lib/objectPath.test.ts` | 从 S3Disk 移植 | prefix、文件名、Windows 保留名、相对路径。 |
| `src/lib/s3ObjectStore.test.ts` | 从 S3Disk 移植并更新 | 分页 list、tree iterator、marker、PUT、GET、DELETE、copy、abort。 |
| `src/lib/storageProfile.test.ts` | 从 S3Disk 移植 | provider/profile/prefix。 |
| `src/lib/sealedStorageConfig.test.ts` | 从 S3Disk 移植并适配 | catalog、profile 密文、owner 分区、失败收口，确保 secret 不明文持久化。 |
| `src/lib/storageProvider.test.ts`、`src/lib/providers/*.test.ts` | 移植 | 三 provider 配置和 S3Client 参数。 |
| `src/lib/s3NoteFile.test.ts` | 新建 | 往返、非法 JSON、版本、owner、content type、base64、tag。 |
| `src/lib/s3NoteTree.test.ts` | 新建 | 深层路径、marker、隐式目录、unknown、排序、重复/非法 key。 |
| `src/lib/s3NoteRepository.test.ts` | 新建 | 完整 list、保存、rename、delete、move、部分失败、unknown 阻断。 |
| `src/App.test.tsx` | 新建 | profile 挂载、目录加载、打开、保存、tag、dirty、错误与 profile 切换的关键集成路径。 |

## 6. 一次性实施内容

### 6.1 建立项目但不升级编辑器

1. 以 KeymasterConnectNotesDemo 的 package、React、BlockNote、Vite 和 TypeScript 组合为基线；
2. 加入 S3Disk 已验证的 AWS SDK 依赖；
3. 加入与当前 Vite 版本兼容的测试工具；
4. 先保证编辑器原样构建，再接入 S3；
5. 不在本单升级 React 18 → 19、Vite 5 → 7 或 BlockNote 大版本。

验收：未接数据前，编辑器组件、样式和 Connect 类型均能 typecheck。

### 6.2 收口唯一 Keymaster 会话

1. 只保留 NotesDemo 的 connect session 真值；
2. Storage Profile 的 encrypt/decrypt 通过一个小型 cipher gateway 调用同一 session client；
3. note Markdown 的 encrypt/decrypt 继续使用同一个 connectSessionId；
4. appView/direct、popup_closed、popup_blocked、resume 和 logout 行为不因 S3 接入改变；
5. logout 与 owner 切换先 abort S3 请求，再清 ObjectStore 和 profile 明文。

禁止让 S3Disk 的 connectClient 与 NotesDemo 的 connectClient 同时存在。

### 6.3 移植 Storage Profile

1. 移植 S3Disk catalog/profile schema 和 provider registry；
2. localStorage namespace 改为 S3Note，避免错误读取其他产品的本机记录；
3. catalog 只含 profile ID、label、provider、时间和 activeProfileId；
4. bucket、endpoint、region、prefix、Access Key 和 Secret Key 均只存在于密文 profile；
5. 激活 profile：解密 → normalize → createObjectStore → probe；
6. probe 成功后才进入目录加载；
7. profile 编辑沿用“先写新密文，再写 catalog，最后清旧密文”的顺序；
8. profile 移除只删本地配置。

### 6.4 目录硬切换

1. 删除原 `loadOwnerSpace/saveOwnerSpace/commitSpace` 路径；
2. profile 挂载后调用 `iterateDirectoryTree("")`；
3. 完整处理 continuation token；
4. 收集 `.s3note`、directory marker 和 unknown objects；
5. 从相对 key 构造路径树；
6. unknown 不展示，但必须进入“受保护未知对象集合”，供 folder 操作阻断；
7. 列表只有全部成功后才整体替换内存树；
8. 中途失败不得提交半棵树为新真值；
9. 手工刷新复用同一入口；
10. 不写任何本地文件列表。

### 6.5 打开笔记

固定链路：

```text
用户选中 .s3note
→ 取消上一条 pending decrypt / open
→ ObjectStore.getObjectBlob(fullKey)
→ 解析 S3NoteFileV1
→ 校验 encryptedByPublicKeyHex
→ cipher.decrypt
→ 装载 CurrentEditorState baseline
```

要求：

- 下载和解密共同属于同一个 open generation；
- 用户切换后，旧 GET 或 decrypt 晚回来必须丢弃；
- parse/owner/decrypt 失败都锁定编辑器，不允许保存覆盖；
- tag 从 `info.tags` 进入 editor 和 baseline；
- title 从 key 解析；
- createdAt/updatedAt 从 info 解析。

### 6.6 保存笔记

固定链路：

```text
校验 title 和目标路径
→ 规范化 tag
→ cipher.encrypt(markdown)
→ 生成 S3NoteFileV1
→ 构造 application/vnd.s3note+json File
→ ObjectStore.putObject()
→ 必要时删除旧 key
→ 更新 baseline
→ 刷新目录
```

要求：

- 新 note 首次 PUT 前不创建占位；
- createdAt 对已有 note 保持，updatedAt 在保存时更新；
- owner 写当前 session ownerPublicKeyHex；
- 同目录目标名在当前列表已存在时阻断；
- 当前保存没有 ETag/If-Match；
- PUT 失败时 draft 原样保留；
- PUT 成功即文件保存成功，后续刷新失败不能把它改判为保存失败；
- title 改变时先 PUT 新 key，成功后再删除旧 key；
- 用户取消保存时复用现有 save cancellation，不得在取消后写 S3。

### 6.7 文件夹和移动

1. create folder 复用 `createDirectory()`；
2. delete folder 只允许目录没有 note、子目录和 unknown object；
3. note move 使用 `copyObject → deleteObject`；
4. folder move 先完整列出 source subtree；
5. source subtree 有 unknown object 时阻断；
6. 目标路径存在任何冲突时，在第一条 copy 前阻断；
7. copy 全部成功后才进入 delete 阶段；
8. 任一步失败就停止，刷新 S3，展示真实结果；
9. 不递归回滚已完成 copy/delete；
10. root 和配置的 prefix 不能移动、重命名或删除。

### 6.8 页面裁剪

从 NotesDemo 删除或隐藏：

- 全局 tag 过滤；
- tag 搜索；
- “删除当前本地数据”；
- localStorage owner notes 相关说明；
- 密文长度来自本地 record 的展示。

保留：

- TagInput；
- title、正文和文档工具栏；
- 文件名搜索；
- tree drag/context menu；
- 保存并切换；
- app banner；
- 移动模式；
- 窄屏目录。

新增：

- Storage Profile 配置/切换；
- provider/bucket/prefix 摘要；
- “刷新 S3”；
- 目录加载/刷新失败状态；
- owner 不匹配、文件格式损坏、未知对象阻断提示；
- “第一版最后写入覆盖”说明。

## 7. 状态与动作规则

### 7.1 顶层状态

```text
startup appView
  → launching | failed

direct
  → LockScreen

authenticated
  → loading profile catalog
      ├─ no profile → configure
      ├─ decrypt/probe failed → profile error
      └─ mounted → listing S3
          ├─ failed → listing error
          └─ success → notes workspace
```

### 7.2 存储状态

保持简单：

```text
unmounted
mounting
listing
ready
mutating
error
```

同一时刻只允许一个目录 mutation。note GET/decrypt 的代际隔离沿用编辑器现有逻辑。

### 7.3 profile 切换

```text
用户请求切 profile
→ 当前 dirty?
    ├─ 是：保存 / 放弃 / 取消
    └─ 否：继续
→ abort 当前 S3 请求和 pending decrypt
→ 清旧 editor/tree/store/明文 profile
→ 解密新 profile
→ probe
→ list tree
```

不能在 dirty 未决时静默切换 profile。

## 8. 特殊情况与强制收口

| 情况 | 必须怎么做 | 不能怎么做 |
| --- | --- | --- |
| 无本地 Storage Profile | 进入 profile 配置页 | 创建默认 bucket/prefix、假装空目录 |
| profile 密文损坏或解密失败 | 不创建 ObjectStore，允许编辑/移除配置 | 猜测凭据、覆盖密文、访问 S3 |
| probe 401/403 | 保留配置，提示凭据/bucket/权限 | 自动改 endpoint、公开 bucket |
| CORS 失败 | 显示当前页面 origin 和 CORS 检查方向 | 后端代理、Worker、`*` 凭据方案 |
| prefix 为空 | 正常以 bucket root 工作并明确展示 `/` | 自动追加应用目录 |
| 初次目录 List 失败 | 停在目录错误态并提供重试 | 把失败显示为空目录 |
| 刷新目录失败且已有树 | 保留屏幕并标记可能过期 | 清空树、写本地缓存兜底 |
| 分页中途失败 | 丢弃本次临时构树结果 | 展示半棵树为成功 |
| prefix 下没有对象 | 显示真正空目录 | 自动创建 `.index.data`、默认 note |
| 遇到普通非 `.s3note` 文件 | 忽略显示并保护不被结构操作影响 | 当笔记解析、删除或随文件夹移动 |
| `.s3note` JSON 损坏 | 显示格式错误、锁编辑器、允许单独删除 | 保存覆盖、自动修复原对象 |
| 文件格式版本不支持 | 明确提示需要兼容应用 | 按 v1 猜字段 |
| encryptedBy 与当前 owner 不同 | 不发 decrypt，显示 key 不匹配 | 试探其他 key、允许覆盖保存 |
| cipher.decrypt 失败 | 保留对象和失败态，可重试打开 | 清文件、写空正文 |
| 新建 note 加密失败 | 保留内存 draft，不访问 S3 | 创建空文件 |
| PUT 失败 | 保留 dirty 和 draft | 更新 baseline、显示成功、自动重试 |
| PUT 成功但刷新失败 | 保存判成功、baseline 更新、提示手工刷新 | 回滚文件、说保存失败 |
| title 目标已存在 | 写入前阻断 | 静默覆盖、自动改名 |
| rename 新 PUT 成功、旧 DELETE 失败 | 采用新 key 为当前结果，刷新后显示重复并提示清旧文件 | 删除新文件回滚、隐藏重复 |
| note copy 成功、delete 失败 | 停止、刷新并显示两个对象 | 假装移动完成 |
| folder move 部分 copy 失败 | 停止、刷新，保留已复制和旧树 | 自动递归回滚或继续 delete |
| folder subtree 有 unknown object | 整项阻断 | 搬走或删除其他应用对象 |
| 删除非空目录 | 阻断 | 递归删除 |
| 外部应用同时覆盖同一 note | 最后成功 PUT 为准，在 UI/README 说明 | 假装已做冲突保护 |
| 打开期间用户切换 note | abort/bump generation，丢弃旧 GET/decrypt 结果 | 旧结果写回新 editor |
| 保存期间用户取消 | 停止后续 S3 写入；已开始且不可取消的结果按真实响应收口 | 取消后继续 DELETE/切换 |
| dirty 时切 profile/logout | 走明确保存/放弃/取消 | 静默丢草稿 |
| 移除 Storage Profile | 只删本地 catalog/密文并清 store | 删除 bucket/prefix 文件 |
| logout | logout 后清 session、store、明文 profile、tree/editor | 删除远端 note 或本地密文 profile |
| 页面刷新/关闭 | 自然丢内存 tree/editor/store，启动后重新 resume/list | 持久化草稿或文件列表 |

## 9. 自动测试要求

### 9.1 `.s3note`

- 合法 v1 编码后解析保持 tags、时间、公钥和 cipher；
- title 不进入文件；
- Markdown 明文不进入编码结果；
- 非法 JSON、未知版本、错误 format、错误 content type、非法 base64 被拒绝；
- owner 不匹配在 decrypt 前被识别；
- tag 使用现有 normalize 规则；
- MIME 和 `.s3note` 扩展名正确。

### 9.2 目录树

- 根目录、深层目录和隐式父目录构建正确；
- marker 只生成目录，不显示为文件；
- `.s3note` 去后缀后成为 title；
- 普通文件被归入 unknown，不显示为 note；
- unknown subtree 阻断 folder delete/move；
- 路径排序稳定；
- 分页完成后才提交树；
- abort/中途失败不返回半棵成功树。

### 9.3 ObjectStore

- 三 provider 的 rootPrefix 正确；
- `listDirectory` 与 `iterateDirectoryTree` 分页正确；
- createDirectory 写尾斜杠零字节 marker；
- putObject Content-Type 正确；
- getObjectBlob/stream 能在浏览器使用；
- deleteObject/deleteDirectoryMarker 正确；
- copyObject 使用同 bucket source/target，不下载到内存；
- abort signal 传入 AWS SDK；
- probe 只执行最小列表，不上传测试文件。

### 9.4 Storage Profile

- catalog 不包含 bucket、endpoint、Access Key、Secret Key；
- profile 密文按 owner 分区；
- prefix 空值和非空值归一正确；
- 新增/编辑 profile 的写入顺序正确；
- catalog 写失败不会破坏旧可用 profile；
- 切换/移除/logout 后内存 store 清空；
- localStorage 不出现明文 secret；
- S3Note 不误读 S3Disk namespace 的本机记录。

### 9.5 编辑器集成

- 首次进入必须等待真实 S3 list；
- 新 note 未保存前没有 PUT；
- 保存调用顺序为 encrypt → PUT；
- encrypt 失败零个 PUT；
- PUT 失败保持 dirty；
- tag 修改会 dirty 并随保存写进文件；
- 打开 note 调用 GET → parse → decrypt；
- owner/parse 失败零个 decrypt 或零个保存；
- 快速切 note 的旧 GET/decrypt 不写回；
- title 修改执行新 PUT 后旧 DELETE；
- refresh 失败不反向判定 PUT 失败；
- 全局 tag UI 和全文搜索不存在；
- localStorage/IndexedDB 没有目录或 note 内容。

### 9.6 回归

- direct login/resume/logout；
- appView opener/ready/launch；
- popup_closed 与 popup_blocked；
- save overlay cancel；
- BlockNote Markdown 导入导出；
- theme/i18n；
- 窄屏目录；
- `npm run typecheck`；
- `npm test`；
- `npm run build`。

## 10. 手工验收场景

### 10.1 前置条件

- 一个可用 Keymaster Connect；
- AWS S3、Cloudflare R2、S3-compatible 至少各准备一个可用测试 profile，若环境无法全部提供，自动测试必须覆盖，真实环境至少完整验证一种；
- bucket CORS 允许部署 origin 的 GET、HEAD、PUT、DELETE 和 CopyObject 所需请求；
- 测试 prefix 一个为空、一个非空；
- 测试账号只授予目标 bucket/prefix 必需权限。

### 10.2 主闭环

```text
首次登录
→ 新增 Storage Profile
→ prefix probe/list
→ 新建目录
→ 新建 note
→ 编辑 title/tag/Markdown
→ 保存
→ 刷新页面
→ resume
→ 重新 list
→ GET/decrypt
→ 内容、tag、时间正确
→ rename/move
→ 删除 note
→ 删除空目录
→ logout
```

### 10.3 故障场景

- 错误 secret；
- 无权限 bucket；
- CORS 缺失；
- 不存在 bucket；
- prefix 为空；
- 深层目录与分页；
- `.s3note` 损坏；
- owner 不匹配；
- encrypt/decrypt popup 被关闭；
- PUT 时断网；
- PUT 成功后模拟 list 失败；
- rename 删除旧 key 失败；
- folder move 中途 copy 失败；
- unknown object 阻断 folder 操作；
- dirty 时切 profile；
- profile 移除后确认远端文件仍在。

## 11. 最终验收清单

### 11.1 硬切换

- [ ] S3Note 不再读取或写入 `justnote:owner:*` notes 容器；
- [ ] 不存在 local notes / S3 notes 运行时双模式或 feature flag；
- [ ] 目录、打开、保存、删除、移动全部通过 ObjectStore；
- [ ] S3 是目录和笔记的唯一持久化真值；
- [ ] `.index.data`、远端 manifest、目录 revision 均不存在；
- [ ] localStorage、IndexedDB、Cache API 中没有文件列表、`.s3note` 或 Markdown；
- [ ] 没有旧本地 notes 自动迁移。

### 11.2 参考系统复用

- [ ] 编辑器结构、dirty/baseline、保存阻断、解密代际与 NotesDemo 行为一致；
- [ ] direct/appView/connect session 只使用 NotesDemo 一套实现；
- [ ] Storage Profile、provider registry、凭据密封和 ObjectStore 与 S3Disk 设计一致；
- [ ] React 组件不直接 import 或调用 AWS SDK；
- [ ] 本仓库不通过绝对路径、symlink 或跨仓库源码 import 运行；
- [ ] 没有为了本单顺便升级 React/Vite/BlockNote 大版本。

### 11.3 Storage Profile

- [ ] 支持 Cloudflare R2、AWS S3、S3-compatible；
- [ ] 支持多个 profile 的新增、编辑、切换和本机移除；
- [ ] prefix 为空时使用 bucket root，非空时严格限制在该 prefix；
- [ ] profile catalog 不含 secret，profile secret 只以 Keymaster 密文持久化；
- [ ] active profile 明文只在内存；
- [ ] profile 切换、logout、移除和页面卸载清空 ObjectStore 与明文；
- [ ] 移除 profile 不删除远端对象。

### 11.4 S3 文件和目录

- [ ] S3 key 为人可读传统路径，未自动追加 owner/profile ID；
- [ ] 空目录使用 S3Disk 尾斜杠 marker；
- [ ] 文件名和目录名使用 S3Disk 路径校验；
- [ ] 目录分页完整读取后构建整棵内存树；
- [ ] 普通未知对象不显示、不读取、不删除；
- [ ] 含 unknown object 的 folder move/delete 被阻断；
- [ ] 初次 list 失败不显示假空目录；
- [ ] 刷新失败保留屏幕并明确提示可能过期；
- [ ] 每次页面刷新重新从 S3 读取，不使用本地列表。

### 11.5 `.s3note` 与编辑

- [ ] 每篇笔记是单个 `.s3note` JSON 文件；
- [ ] info、tag 和 cipher 位于同一个文件；
- [ ] S3 中没有 Markdown 明文或 BlockNote JSON；
- [ ] title/folder 只由 key 表达；
- [ ] tag 可编辑、可放弃、参与 dirty 并随文件保存；
- [ ] 全局 tag 过滤和全文搜索未实现；
- [ ] 打开顺序为 GET → parse/owner check → decrypt；
- [ ] 保存顺序为 encrypt → PUT；
- [ ] encrypt/PUT 失败保留 draft 且不更新 baseline；
- [ ] PUT 成功、list 失败仍正确显示“已保存、目录刷新失败”；
- [ ] 损坏、未知版本、owner 不匹配和 decrypt 失败均不会覆盖原对象。

### 11.6 操作与失败

- [ ] 新 note 未保存前不创建 S3 占位；
- [ ] 重名目标在已知目录中被阻断；
- [ ] rename/move 使用 copy/put 成功后再 delete；
- [ ] copy 成功/delete 失败后刷新显示真实重复对象；
- [ ] folder move 先检查全部目标冲突和 unknown，再开始 copy；
- [ ] folder move 部分失败不自动回滚、不继续危险 delete；
- [ ] 非空目录不能删除，根目录不能操作；
- [ ] 第一版明确采用最后 PUT 覆盖，不伪装 ETag 冲突保护；
- [ ] 没有自动重试、后台队列、事务恢复、递归强删或回收站。

### 11.7 安全

- [ ] localStorage/IndexedDB/URL/日志没有 Access Key ID、Secret Access Key 和 Markdown 明文；
- [ ] 日志没有 nonce、cipherbytes 或完整 `.s3note`；
- [ ] owner 不匹配时不发 decrypt；
- [ ] logout 后不能继续使用旧 ObjectStore；
- [ ] CORS/权限失败不触发后端代理、公开 bucket 或权限放宽；
- [ ] “删除当前本地数据”没有被替换成远端递归删除入口。

### 11.8 自动与真实环境验证

- [ ] `npm run typecheck` 通过；
- [ ] `npm test` 通过；
- [ ] `npm run build` 通过；
- [ ] 源码扫描确认不存在 `.index.data`、IndexedDB 文件缓存和 local notes 容器；
- [ ] 真实 Keymaster + 至少一个真实 S3 provider 完成主闭环；
- [ ] 空 prefix 与非空 prefix 各完成一次 list/save/reload/open；
- [ ] 浏览器刷新、profile 切换、logout 后没有明文 secret 或旧目录残留；
- [ ] 故障场景的 UI 均没有假成功、静默覆盖未知对象或无限重试。

全部勾选后，本次 S3Note 一次性硬切换完成。
