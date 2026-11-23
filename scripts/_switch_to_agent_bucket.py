# -*- coding: utf-8 -*-
"""把 yudao infra 的主存储切到 agent 桶。

endpoint 用 127.0.0.1（infra 与 MinIO 同机，且避免走到进程级代理），
domain 用对外 IP（用户浏览器要能打开附件）。
"""
import json

import psycopg2

CONFIG = {
    "@class": "cn.iocoder.yudao.module.infra.framework.file.core.client.s3.S3FileClientConfig",
    "endpoint": "http://127.0.0.1:9000",
    # yudao 在 enablePublicAccess 时按 domain + path 拼 URL，domain 必须含桶名
    "domain": "http://10.1.6.35:9000/agent",
    "bucket": "agent",
    "accessKey": "minioadmin",
    "accessSecret": "minioadmin",
    "enablePathStyleAccess": True,
    "enablePublicAccess": True,
    "region": "us-east-1",
}

c = psycopg2.connect(
    host="127.0.0.1", port=5432, dbname="agent-sys", user="postgres", password="postgres"
)
c.set_client_encoding("UTF8")
cur = c.cursor()
cur.execute(
    """update infra_file_config
          set config = %s, name = %s, remark = %s, updater = 1, update_time = now()
        where master = true and deleted = 0""",
    (
        json.dumps(CONFIG, ensure_ascii=False),
        "本地 MinIO（agent 桶）",
        "与 agent-platform 共用 agent 桶；feedback/ 前缀公开读（见桶策略），AUDIO/ 保持私有。"
        "endpoint 走 127.0.0.1（同机），domain 给用户可访问的对外地址",
    ),
)
print("更新行数:", cur.rowcount)
c.commit()
c.close()
