# 私有账号与云端收藏

站点不提供公开注册。访客仍可使用原来的本机收藏；受邀账号登录后使用自己的云端收藏。不会自动上传或覆盖访客收藏，需在「我的收藏」点击「导入本机已有收藏」。隐藏商品暂时仍是浏览器本机设置。

## 创建账号邀请

运行 `python scripts/invite-account.py 用户名`。用户名限 3–32 位小写字母、数字、下划线或连字符。一次性链接写入 `data/invitations/用户名.txt`，七天有效。只将对应链接交给对应使用者；对方自行设置至少 6 字符的密码。邀请文件已被 git 忽略，切勿提交。

## 存储与部署

账号数据库是 Cloudflare D1 `deals-accounts`，通过 `ACCOUNTS_DB` 绑定；与抓价用的 `data/deals.db` 完全独立，定时抓价不会覆盖账号或收藏。首次建表执行 `npx wrangler d1 execute ACCOUNTS_DB --remote --file migrations/0001_accounts.sql`。不要删除或替换已绑定数据库。

`functions/api/[[path]].js` 调用 `server/accounts.mjs`，仅 `/api/*` 使用动态服务。报告生成器写入 `_routes.json` 保证商品页面、字体和图片保持静态托管。部署必须在仓库根运行 Wrangler，自动任务已采用此方式。

密码使用每账号随机盐与 scrypt（N=32768、r=8、p=3）；服务端只保存会话随机令牌的 SHA256 摘要。会话 Cookie 为 HttpOnly、Secure、SameSite=Strict，30 天到期。所有写请求检查同源 Origin；登录限流；收藏数据按用户 ID 查询并校验外链。修改密码会注销该账号的其他会话。

收藏逐件同步，断网时待同步操作按账号缓存在浏览器，重连后重试，避免整份快照互相覆盖。有待同步操作时会阻止退出；会话过期后重登同账号可继续同步。切回网页或每 30 秒会刷新账号收藏。

本地验证：`npm test`，以及 `npx wrangler d1 execute ACCOUNTS_DB --local --file migrations/0001_accounts.sql` 和 `npx wrangler pages dev reports --port 8788`。测试邀请可用 `python scripts/invite-account.py test_local --local`。账号专项测试使用真实内存 SQLite，覆盖邀请重放、过期、账号隔离、密码轮换、退出、跨站写入和登录限流。

## 超级管理员

保留用户名 `lxy` 为唯一超级管理员；用户名由服务端的邀请记录确定，不能在浏览器修改，也不能通过公开注册创建。现有 lxy 会话刷新页面后即可获得管理入口，无需修改密码。

「我的收藏 → 人员与邀请管理」支持生成七天有效的一次性邀请、查看注册人员及收藏数量、只读查看各人的收藏、作废未使用邀请。同名重新邀请会作废旧链接。完整链接只在生成当次显示，数据库只保存令牌摘要；遗失链接请重新邀请。

普通用户不能访问任何 `/api/admin/*` 接口。管理员查看用户收藏、创建邀请和作废邀请会写入 `admin_audit`。账号激活前必须勾选“超级管理员 lxy 可查看云端收藏”的说明；登录后的账号面板也会持续显示该说明。

部署此版本前执行 `npx wrangler d1 execute ACCOUNTS_DB --remote --file migrations/0002_admin.sql`；此迁移只新增操作记录表，不修改已有账号、密码或收藏。
