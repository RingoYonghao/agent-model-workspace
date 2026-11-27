-- 本地 Stripe 联调：pay 应用 / 渠道 / 计费开关（幂等，可重复执行）
--
-- 目标库：agent-sys（pay 模块的库）
--   PGPASSWORD=*** PGCLIENTENCODING=UTF8 \
--     "F:/ProgramFiles/PostgreSQL/17/bin/psql.exe" -U postgres -h 127.0.0.1 -d agent-sys \
--     -f scripts/fake-stripe/seed.sql
--
-- 密钥一个字都不进库：StripePayClientConfig 的字段全是 @JsonIgnore，
-- 运行时从环境变量读（STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET / STRIPE_PUBLISHABLE_KEY /
-- STRIPE_API_BASE_URL）。`config` 里只留 `@class`——PayClientConfig 是多态反序列化，
-- 少了它渠道行加载时就报错。

-- 1. pay 应用：trade 用 app_key 找它建支付单（trade 侧 billing.pay.app-key 同名）
insert into pay_app (id, app_key, name, status, remark,
                     order_notify_url, refund_notify_url, transfer_notify_url,
                     creator, create_time, updater, update_time, deleted, tenant_id)
values ('app_fake_stripe_1', 'local_billing_app', 'Billing Local (fake stripe)', 0, '',
        'http://127.0.0.1:38086/admin-api/pay/notify/order',
        'http://127.0.0.1:38086/admin-api/pay/notify/refund',
        '', 'system', now(), 'system', now(), 0, 1)
on conflict (id) do nothing;

-- 2. pay 渠道：code 必须是 stripe（PayChannelEnum.STRIPE）
insert into pay_channel (id, code, status, remark, fee_rate, app_id, config,
                         creator, create_time, updater, update_time, deleted, tenant_id)
values ('ch_fake_stripe_1', 'stripe', 0, '', 0, 'app_fake_stripe_1',
        '{"@class":"cn.iocoder.yudao.module.pay.framework.pay.core.client.impl.stripe.StripePayClientConfig"}',
        'system', now(), 'system', now(), 0, 1)
on conflict (id) do nothing;

-- 3. 计费总开关：false 时 /trade/plan/list 全档 purchasable=false、blockReason=BILLING_DISABLED，
--    下单会被 1_060_00x 拦住，联调前必须打开。联调完记得改回 false（见文件末尾）。
update infra_config set value = 'true', update_time = now()
 where config_key = 'billing.enabled' and deleted = 0;

-- 4. 2026-11-27 之前的 sql/postgresql 建出来的库里，`pay_order.body` 是
--    `NOT NULL` 且没有默认值；而建支付单的入参允许 body 为空，于是每次建支付单
--    都 500 `null value in column "body"`，trade 侧只看到「支付发起失败」。
--    DDL 源文件已补 DEFAULT ''，这行只是给老库补一次（新库不用跑也不会报错）。
alter table pay_order alter column body set default '';

-- ========== 联调结束、恢复现场（手工执行，不在本文件里自动跑） ==========
-- update infra_config set value = 'false', update_time = now() where config_key = 'billing.enabled';
-- delete from pay_channel where id = 'ch_fake_stripe_1';
-- delete from pay_app     where id = 'app_fake_stripe_1';
--
-- 会员侧数据（订单 / 订阅 / 权益）没有清理脚本：driver 一次跑完就给该会员留下
-- 一条生效中的订阅，换个会员或先软删上一轮的 trade_subscription 再跑。
