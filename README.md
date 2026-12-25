# 虫运放行台 · Beetle Pass

[下载三端完整源码](./beetle-pass-source.zip)

客户提交需求和售后证据，代理核价、查看天气风险并登记寄件，老板在观察台分单、审批和处理售后。

压缩包包含前端、Netlify Functions、数据库建表脚本、依赖锁文件、配置与部署说明，共 16 个文件。解压后进入 `beetle-pass` 目录，按其中的 README 部署。

首次部署请在 Netlify 的 Functions 环境变量中设置 `BOSS_PIN` 和 `SESSION_SECRET`。本版本已移除预设登录口令和固定会话密钥，代理账号由老板创建。请勿将实际密钥或真实订单提交到仓库。
