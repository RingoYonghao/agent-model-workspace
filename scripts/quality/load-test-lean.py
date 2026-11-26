#!/usr/bin/env python3
"""计费域压测的「精简客户端」——用来量服务端，而不是量压测工具本身。

## 为什么要有这个脚本

`load-test.ps1` 每个 worker 起一个 PowerShell runspace、每请求做一次 `ConvertFrom-Json`，
10 并发就自己饱和了（2026-11-26 实测：压 `plan/list` 只跑出 232~463 RPS）。客户端一饱和，
请求就在客户端排队，排出来的尾延迟被记到了服务端头上——同一时刻同一条请求，PS 客户端报
P99 291.2ms，这个脚本报 32.7ms，而服务端日志里 p99 只有 3ms。

所以分工是：

| 并发 | 用哪个 | 原因 |
|---|---|---|
| 1~5 | `load-test.ps1` | 客户端不成瓶颈，两种口径一致（48.0 vs 52.2ms） |
| ≥10 | 本脚本 | PS 客户端先饱和，测到的是 PowerShell |

## 用法

    python -I scripts/quality/load-test-lean.py --conc 10 --secs 30 \
        --url http://127.0.0.1:38091/app-api/trade/plan/list --token <会员token>

    # 写接口：幂等键位置写 {{uuid}}，每次请求换成新值
    python -I scripts/quality/load-test-lean.py --conc 5 --secs 60 --method POST \
        --url http://127.0.0.1:38091/app-api/trade/order --token <会员token> \
        --body '{"skuCode":"monthly","currency":"USD","idempotencyKey":"{{uuid}}",...}'

    # 不带鉴权（rpc 接口）：--token - 或省略
    python -I scripts/quality/load-test-lean.py --conc 20 --secs 20 --method POST \
        --url 'http://127.0.0.1:38091/rpc-api/trade/entitlement/check?userId=1001&action=SHARE'

## 判据

必须解析响应体的 `CommonResult.code`，不能只看 HTTP 状态码：yudao 把业务失败包成
HTTP 200 + `{"code":400/500,…}`。上一轮就因为幂等键超 32 字符，400 条样本全返回 `code:400`
一条订单没建，却被当成「5 并发 P99 1757ms」写进了 tasks.md。

写接口跑完一定要回数据库核对行数与样本数（见 tasks.md T118 的「数据核对」）。
"""

import argparse
import http.client
import json
import sys
import threading
import time
import uuid


def main() -> int:
    ap = argparse.ArgumentParser(description="计费域压测精简客户端（量服务端，不量 PowerShell）")
    ap.add_argument("--url", required=True, help="完整 URL，例 http://127.0.0.1:38091/app-api/trade/plan/list")
    ap.add_argument("--conc", type=int, default=10, help="并发线程数，默认 10")
    ap.add_argument("--secs", type=int, default=30, help="持续秒数，默认 30")
    ap.add_argument("--method", default="GET", choices=["GET", "POST", "PUT", "DELETE"])
    ap.add_argument("--body", default="", help="JSON 请求体；幂等键位置写 {{uuid}}")
    ap.add_argument("--token", default="-", help="会员 Bearer token；'-' 表示不带鉴权")
    ap.add_argument("--header", action="append", default=[], help="额外头，形如 k=v，可重复")
    ap.add_argument("--tenant-id", default="1", help="tenant-id 头，默认 1（直连 38091/38081 必带）")
    args = ap.parse_args()

    # http.client 要拆出 host/port/path；这里只支持 http://127.0.0.1:port/path 形态
    if not args.url.startswith("http://"):
        print(f"只支持 http:// 地址：{args.url}", file=sys.stderr)
        return 2
    rest = args.url[len("http://"):]
    hostport, _, path = rest.partition("/")
    path = "/" + path
    host, _, port_s = hostport.partition(":")
    port = int(port_s or "80")

    base_headers = {"tenant-id": args.tenant_id, "Accept": "application/json"}
    if args.token and args.token != "-":
        base_headers["Authorization"] = "Bearer " + args.token
    for h in args.header:
        k, _, v = h.partition("=")
        if not k:
            print(f"--header 要写成 k=v：{h}", file=sys.stderr)
            return 2
        base_headers[k] = v

    rows: list[float] = []
    errors: dict[str, int] = {}
    lock = threading.Lock()
    deadline = time.time() + args.secs

    def worker() -> None:
        # 每个线程一条长连接：keep-alive 复用，避免把 TCP 握手算进延迟
        conn = http.client.HTTPConnection(host, port, timeout=30)
        local: list[float] = []
        local_err: dict[str, int] = {}
        try:
            while time.time() < deadline:
                headers = base_headers
                body = None
                if args.body:
                    body = args.body.replace("{{uuid}}", uuid.uuid4().hex)
                    headers = dict(base_headers)
                    headers["Content-Type"] = "application/json"
                t0 = time.perf_counter()
                try:
                    conn.request(args.method, path, body=body, headers=headers)
                    resp = conn.getresponse()
                    text = resp.read()
                    local.append((time.perf_counter() - t0) * 1000)
                    if resp.status < 200 or resp.status >= 300:
                        k = f"http {resp.status}"
                        local_err[k] = local_err.get(k, 0) + 1
                        continue
                    # 只有带 code 字段的 CommonResult 才判业务码；/actuator/health 没有 code，跳过
                    try:
                        parsed = json.loads(text)
                    except (ValueError, UnicodeDecodeError):
                        continue
                    if isinstance(parsed, dict) and "code" in parsed and int(parsed["code"]) != 0:
                        msg = str(parsed.get("msg", ""))[:40]
                        k = f"biz {parsed['code']}: {msg}"
                        local_err[k] = local_err.get(k, 0) + 1
                except Exception as exc:  # noqa: BLE001 - 压测里任何异常都要计入错误，不能中断
                    local.append((time.perf_counter() - t0) * 1000)
                    k = type(exc).__name__
                    local_err[k] = local_err.get(k, 0) + 1
                    # 连接可能已被服务端关掉，重建一条继续跑
                    try:
                        conn.close()
                    except Exception:  # noqa: BLE001
                        pass
                    conn = http.client.HTTPConnection(host, port, timeout=30)
        finally:
            conn.close()
            with lock:
                rows.extend(local)
                for k, v in local_err.items():
                    errors[k] = errors.get(k, 0) + v

    threads = [threading.Thread(target=worker) for _ in range(args.conc)]
    started = time.perf_counter()
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    wall = time.perf_counter() - started

    rows.sort()
    n = len(rows)

    def q(p: float) -> float:
        return rows[min(n - 1, int(n * p))] if n else 0.0

    total_err = sum(errors.values())
    print(
        f"{args.method} {path} conc={args.conc} n={n} rps={n / wall:.1f} "
        f"p50={q(0.5):.1f} p95={q(0.95):.1f} p99={q(0.99):.1f} max={rows[-1]:.1f} err={total_err}"
        if n
        else f"{args.method} {path} conc={args.conc} 没有样本（请求全部失败）"
    )
    for k, v in sorted(errors.items(), key=lambda kv: -kv[1])[:5]:
        print(f"   {k} x{v}")
    return 0 if total_err == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
