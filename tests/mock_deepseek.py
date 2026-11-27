#!/usr/bin/env python3
"""OpenAI/DeepSeek 兼容的 mock 服务, 用来在不需要真实 Key 的情况下验证 AI 链路。

用法:
    .venv/bin/python tests/mock_deepseek.py 8899
然后在“AI 设置”里把 Base URL 填成 http://127.0.0.1:8899, API Key 随便填一个非空值。

- 按 system prompt 区分“填表”和“诊断”, 返回固定 JSON
- 故意包含白名单外的字段(preCmd / bogusField), 用来验证后端会丢弃它们
- 每个请求(含是否带 Authorization)追加到 <脚本目录>/mock_requests.log 方便核对脱敏效果
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mock_requests.log")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8899

FILL = {
    "patch": {
        "project": "mock_fill_proj",
        "threads": "12",
        "queue": "AMD_9654",
        "sampleName": "mock_sample",
        "refGtf": "/data/ref/A.genes.gtf",
        "bogusField": "should_be_dropped",   # 不在白名单, 后端应丢弃
        "preCmd": "export FOO=1",            # 填表不允许, 后端应丢弃
    },
    "notes": "mock: 填了项目名、线程和队列",
    "missing": ["测序数据的 FLNC 路径", "工作目录"],
}
DIAG = {
    "summary": "mock: mmseqs 不在 PATH 里",
    "cause": "conda 环境没有激活, 或者 preCmd 没有把环境 bin 加进 PATH",
    "severity": "error",
    "fixes": [
        {"text": "在“额外环境命令”里加上环境 bin 目录", "patch": {"preCmd": "export PATH=/env/bin:$PATH"}},
        {"text": "把线程数调小一点", "patch": {"threads": "8", "notAField": 1}},
        {"text": "这条没有 patch", "patch": {}},
    ],
    "retry_recommended": True,
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n).decode("utf-8", "replace")
        try:
            body = json.loads(raw)
        except ValueError:
            body = {}
        msgs = body.get("messages") or []
        system = " ".join(m.get("content", "") for m in msgs if m.get("role") == "system")
        user = " ".join(m.get("content", "") for m in msgs if m.get("role") == "user")
        payload = DIAG if "故障诊断助手" in system else FILL
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps({
                "path": self.path,
                "auth_present": bool(self.headers.get("Authorization")),
                "model": body.get("model"),
                "json_mode": "response_format" in body,
                "system": system[:40],
                "user": user,
            }, ensure_ascii=False) + "\n")
        out = json.dumps({"choices": [{"message": {"role": "assistant",
                                                   "content": json.dumps(payload, ensure_ascii=False)}}]},
                         ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)


if __name__ == "__main__":
    open(LOG, "w").close()
    print("mock deepseek on http://127.0.0.1:%d  (请求记录: %s)" % (PORT, LOG), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
