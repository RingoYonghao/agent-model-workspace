import psycopg2
c = psycopg2.connect(host="127.0.0.1", port=5432, dbname="agent-sys", user="postgres", password="postgres")
cur = c.cursor()
print("=== 匿名账号是否有档案/草稿（验证游客能否记录）===")
cur.execute("""select p.id, p.user_id, p.divination_type, p.name, p.matter,
                      (p.output_data is null) as no_output,
                      (p.output_data->>'savedAt') is null as no_savedat
               from archive_profile p order by p.create_time desc limit 8""")
for r in cur.fetchall():
    print("  ", r)
print()
cur.execute("select user_id, divination_type, count(*) from archive_profile group by 1,2 order by 3 desc limit 8")
print("按用户分布:", cur.fetchall())
print()
print("=== merged_user_id（匿名升级合并）===")
cur.execute("select id, nickname, user_type, device_id, merged_user_id from member_user where merged_user_id is not null or user_type <> 0 limit 5")
print("  ", cur.fetchall() or "（无合并记录）")
c.close()