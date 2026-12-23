# DayPlan 双端同步部署说明（Supabase）

## 当前方案
- 手机 APK 和网页共用 React 页面与 Dexie 本地数据库。
- Supabase Auth 负责单用户登录；Postgres 保存个人数据快照。
- RLS 以 auth.uid() 限制每个账号只能访问自己的快照。
- save_dayplan_snapshot(expected_version, snapshot) 使用乐观并发控制，避免旧设备静默覆盖新数据。
- 手机通知仍由 Android 本地通知负责，不依赖云端或网页常驻。

## 需要在 Supabase 控制台完成的操作
1. 创建一个 Supabase 项目。
2. Authentication -> Providers 中启用 Email 登录。
3. Authentication -> Settings 中关闭公开注册（Allow new users to sign up）。
4. 只在 Authentication -> Users 中手动创建/邀请自己的唯一账号。
5. SQL Editor 执行 supabase/migrations/202612220001_dayplan_snapshot.sql。
6. 复制 Project URL 和 anon/public key。不要复制 service_role key 到客户端。

## 前端环境变量
在本地创建未提交到 Git 的 .env.local：
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY

GitHub Actions 构建时，在仓库 Settings -> Secrets and variables -> Actions 中设置：
- VITE_SUPABASE_URL
- VITE_SUPABASE_ANON_KEY

anon/public key 可以用于客户端，数据安全必须由 RLS 提供。绝不能把 service_role key 放进 APK、网页或 Git 仓库。

## 数据迁移与安全
- 启用云同步前，先在旧设备导出全量备份。
- 首次登录必须选择本机数据或云端数据作为初始化来源，不能自动覆盖。
- 暂不删除本地数据；同步稳定后再考虑清理旧备份。
