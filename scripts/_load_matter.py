import re

import psycopg2

SQL_PATH = r"f:\Workspaces\58部门ai\agent-model\agent-cloud-mini\sql\miniapp\liuyao_matter_types.sql"

sql = open(SQL_PATH, encoding="utf-8").read()
c = psycopg2.connect(host="127.0.0.1", port=5432, dbname="agent-sys", user="postgres", password="postgres")
cur = c.cursor()
cur.execute(sql)
c.commit()

cur.execute(
    "select type, count(*) from archive_tag where divination_type = 5 group by 1 order by 1"
)
print("灌库结果（type=1 大类 / type=2 小类）:", cur.fetchall())
cur.execute(
    "select name from archive_tag where divination_type = 5 and type = 1 order by sort"
)
print("大类:", [r[0] for r in cur.fetchall()])
cur.execute(
    "select count(*) from archive_tag where divination_type = 5 and type = 2"
)
print("小类总数:", cur.fetchone()[0])
c.close()
