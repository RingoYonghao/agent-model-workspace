import psycopg2
c = psycopg2.connect(host="127.0.0.1", port=5432, dbname="agent-sys", user="postgres", password="postgres")
cur = c.cursor()
cur.execute("select column_name from information_schema.columns where table_name='member_user' order by ordinal_position")
cols = [r[0] for r in cur.fetchall()]
print("member_user 列:", cols)
pick = [x for x in ("id", "mobile", "nickname", "status", "register_ip", "create_time", "deleted") if x in cols]
cur.execute(f"select {', '.join(pick)} from member_user order by create_time desc limit 6")
print("最近账号:")
for r in cur.fetchall():
    print("  ", r)
cur.execute("select count(*) from member_user")
print("总数:", cur.fetchone()[0])
c.close()