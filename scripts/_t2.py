import json, urllib.request, urllib.error
BASE = "http://127.0.0.1:38080"
H = {"Content-Type": "application/json", "tenant-id": "1", "terminal": "2"}

def call(path, body, token=None, label=""):
    h = dict(H)
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode("utf-8"), headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        print(f"[{label}] HTTP {e.code} {e.read().decode('utf-8','replace')[:200]}")
    except Exception as e:
        print(f"[{label}] ERR {e}")

j = call("/app-api/member/auth/anonymous-login", {"deviceId": "d1_h5_" + "c"*32}, None, "anon")
tok = j["data"]["accessToken"]
print("anon userId:", j["data"]["userId"])

r = call("/app-api/miniapp/archive/create", {
    "divinationType": 5, "name": "游客丙", "gender": 1, "matter": "测试占事",
    "inputMethod": "manual", "eventTime": "2026-10-24 09:30:00", "eventPrecision": 0,
    "outputData": json.dumps({"gua": "水地比"}, ensure_ascii=False), "tagIds": []
}, tok, "建档")
print("建档完整返回:", json.dumps(r, ensure_ascii=False))