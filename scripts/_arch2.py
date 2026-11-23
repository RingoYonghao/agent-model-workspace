import psycopg2

c = psycopg2.connect(host="127.0.0.1", port=5432, dbname="agent-sys", user="postgres", password="postgres")
cur = c.cursor()

print("=== archive_tag 样本数据（分类标签是否现成）===")
cur.execute("select id, parent_id, name, type, scope, divination_type, sort from archive_tag order by divination_type, sort limit 20")
for r in cur.fetchall():
    print("  ", r)

print()
print("=== archive_profile 列 ===")
cur.execute("select column_name from information_schema.columns where table_name='archive_profile' order by ordinal_position")
print("  ", [r[0] for r in cur.fetchall()])

print()
print("=== 占事类型相关字典 ===")
cur.execute("select type, name from system_dict_type where type ilike '%%matter%%' or type ilike '%%divin%%' or type ilike '%%liuyao%%' or type ilike '%%gua%%'")
print("  ", cur.fetchall() or "（无）")

print()
print("=== miniapp_menu 列（菜单上下架）===")
cur.execute("select column_name from information_schema.columns where table_name='miniapp_menu' order by ordinal_position")
print("  ", [r[0] for r in cur.fetchall()])

print()
print("=== miniapp_config 是否存业务配置 ===")
cur.execute("select column_name from information_schema.columns where table_name='miniapp_config' order by ordinal_position limit 12")
print("  ", [r[0] for r in cur.fetchall()])
c.close()
