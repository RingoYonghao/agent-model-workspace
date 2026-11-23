import json
import urllib.error
import urllib.request

import psycopg2

BASE = "http://127.0.0.1:38080"
H = {"Content-Type": "application/json", "tenant-id": "1", "terminal": "2"}


def call(path, body, token=None, label=""):
    h = dict(H)
    if token:
        h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode("utf-8"), headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        print(f"[{label}] HTTP {e.code} {e.read().decode('utf-8', 'replace')[:200]}")
    except Exception as e:
        print(f"[{label}] ERR {e}")


def anon(device):
    j = call("/app-api/member/auth/anonymous-login", {"deviceId": device}, None, "anon")
    d = j["data"]
    print(f"  匿名登录 userId={d['userId']}")
    return d["accessToken"], d["userId"]


tokA, uidA = anon("d1_h5_" + "a" * 32)
tokB, uidB = anon("d1_h5_" + "b" * 32)

# A 建一条六爻草稿（birthInput = 六爻指定原文）
yaos = [1, 0, 1, 1, 0, 1]  # 初→上：老阴/少阳/少阴/少阴/少阳/老阳（示例）
created = call("/app-api/miniapp/archive/create", {
    "divinationType": 5,
    "name": "游客甲",
    "gender": 1,
    "matter": "这次跳槽能否成？",
    "inputMethod": "manual",
    "birthInput": json.dumps({"yaos": yaos, "method": "manual"}, ensure_ascii=False),
    "eventTime": "2026-10-24 09:30:00",
    "eventPrecision": 0,
    "outputData": json.dumps({"gua": "水地比", "test": True}, ensure_ascii=False),
    "tagIds": []
}, tokA, "A建档")
profileId = (created or {}).get("data")
print("A 建的档案 id:", profileId)

# A 再存一条 AI 解读（note）
note = call("/app-api/miniapp/archive/note/create", {
    "profileId": profileId, "type": 3, "title": "游客甲的解读",
    "content": json.dumps({"text": "测试解读", "savedAt": 1}, ensure_ascii=False), "source": 2
}, tokA, "A建note")
print("note:", json.dumps(note, ensure_ascii=False)[:120])

# B 合并 A
merged = call("/app-api/miniapp/archive/merge", {"anonymousUserId": uidA}, tokB, "B合并A")
print("合并结果:", json.dumps(merged, ensure_ascii=False))

c = psycopg2.connect(host="127.0.0.1", port=5432, dbname="agent-sys", user="postgres", password="postgres")
cur = c.cursor()
cur.execute("select user_id, name, divination_type from archive_profile where id = %s", (profileId,))
row = cur.fetchone()
print("库中档案归属:", row)
ok = bool(row) and row[0] == uidB
print("结论: 归属已变为 B(%s) -> %s" % (uidB, "PASS" if ok else "FAIL"))
cur.execute("select user_id from archive_note where profile_id = %s", (profileId,))
n = cur.fetchone()
print("note 归属:", n, "->", "PASS" if n and n[0] == uidB else "FAIL")
c.close()
