-- 媒体库对普通用户公开（迁移 005 新增）
-- grant_all_users = 1 表示所有普通用户（包括之后新建的普通用户）无需单独授权即可访问该媒体库；
-- grant_all_users = 0 时，普通用户仅能通过 library_users 中的显式授权访问。
ALTER TABLE libraries ADD COLUMN grant_all_users INTEGER NOT NULL DEFAULT 0
    CHECK (grant_all_users IN (0, 1));
