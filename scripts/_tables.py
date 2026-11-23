import psycopg2

for db in ("agent-sys", "agent_platform"):
    print("=" * 20, db, "=" * 20)
    c = psycopg2.connect(host="127.0.0.1", port=5432, dbname=db, user="postgres", password="postgres")
    cur = c.cursor()
    cur.execute("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")
    print("表:", [r[0] for r in cur.fetchall()])
    c.close()