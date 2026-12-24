-- 用户头像（迁移 004 新增）
-- avatar 保存用户上传并压缩后的头像图片 data URL（data:image/(png|jpeg|webp);base64,...），
-- 为空字符串表示未设置头像，前端展示系统默认头像。
ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT '';
