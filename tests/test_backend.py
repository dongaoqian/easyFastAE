#!/usr/bin/env python3
"""后端测试: 用一个本地假 SSH 服务器验证登录/上传/执行/摘要/路径与参数白名单。

运行: .venv/bin/python tests/test_backend.py
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import paramiko

ROOT = Path(__file__).resolve().parent.parent
os.environ["EASYAE_HOME"] = tempfile.mkdtemp(prefix="easyae-home-")
sys.path.insert(0, str(ROOT))

import app as easyae  # noqa: E402

easyae.TOKEN = "test-token"

HOST_KEY = paramiko.RSAKey.generate(2048)
WORKDIR = tempfile.mkdtemp(prefix="easyae-remote-")
FAILED = []


def check(name, cond, extra=""):
    if cond:
        print("  ok   " + name)
    else:
        print("  FAIL " + name + ("\n       " + str(extra) if extra else ""))
        FAILED.append(name)


def _run_on_channel(chan, cmd):
    stdin_data = b""
    chan.settimeout(3.0)
    try:
        while True:
            d = chan.recv(65536)
            if not d:
                break
            stdin_data += d
    except (socket.timeout, EOFError):
        pass
    try:
        res = subprocess.run(["bash", "-c", cmd], input=stdin_data or None,
                             capture_output=True, env=os.environ.copy(), timeout=120)
        chan.sendall(res.stdout + res.stderr)
        chan.send_exit_status(res.returncode)
    except Exception as e:  # noqa: BLE001
        chan.sendall(str(e).encode())
        chan.send_exit_status(1)
    finally:
        try:
            chan.close()
        except Exception:
            pass


class FakeServer(paramiko.ServerInterface):
    def check_auth_password(self, username, password):
        return paramiko.AUTH_SUCCESSFUL

    def get_allowed_auths(self, username):
        return "password"

    def check_channel_request(self, kind, chanid):
        return paramiko.OPEN_SUCCEEDED if kind == "session" else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_exec_request(self, channel, command):
        threading.Thread(target=_run_on_channel, args=(channel, command.decode()), daemon=True).start()
        return True


def _handle_conn(sock):
    try:
        t = paramiko.Transport(sock)
        t.add_server_key(HOST_KEY)
        t.start_server(server=FakeServer())
        while t.is_active():
            chan = t.accept(0.5)
            if chan is None and not t.is_active():
                break
    except Exception:
        pass


def start_fake_ssh():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", 0))
    srv.listen(64)
    port = srv.getsockname()[1]

    def loop():
        while True:
            try:
                c, _ = srv.accept()
            except OSError:
                return
            threading.Thread(target=_handle_conn, args=(c,), daemon=True).start()

    threading.Thread(target=loop, daemon=True).start()
    return port


def main():
    port = start_fake_ssh()
    time.sleep(0.3)
    client = easyae.app.test_client()
    H = {"X-Token": "test-token"}

    print("\n1. 鉴权与 Host")
    r = client.get("/api/health")
    check("health 200", r.status_code == 200 and r.get_json()["ok"])
    r = client.get("/api/clusters")
    check("没有 token 被拒", r.status_code == 403, r.get_data(as_text=True)[:120])
    r = client.get("/api/clusters", headers={"X-Token": "wrong"})
    check("错误 token 被拒", r.status_code == 403)
    r = client.get("/api/clusters", headers=H)
    check("正确 token 通过", r.status_code == 200)

    print("\n2. 连接 CRUD 与密钥不外泄")
    r = client.post("/api/clusters", headers=H, json={
        "name": "fake", "host": "127.0.0.1", "port": port, "username": "tester",
        "auth": "password", "password": "secret-pass", "scheduler": "slurm",
        "queue": "AMD_9654", "workdir": WORKDIR,
        "allele_home": WORKDIR + "/Allele-Express_mod", "env_name": ""
    })
    check("创建连接", r.status_code == 200, r.get_data(as_text=True)[:200])
    cid = r.get_json()["cluster"]["id"]
    body = r.get_data(as_text=True)
    check("响应里没有密码", "secret-pass" not in body and "enc:" not in body, body[:200])
    check("has_password=true", r.get_json()["cluster"]["has_password"] is True)
    r = client.get("/api/clusters", headers=H)
    check("列表也不含密文", "enc:" not in r.get_data(as_text=True))

    print("\n3. 连接测试 (假 SSH)")
    Path(WORKDIR, "Allele-Express_mod", "scripts").mkdir(parents=True, exist_ok=True)
    Path(WORKDIR, "Allele-Express_mod", "scripts", "run.py").write_text("#fake\n")
    r = client.post("/api/clusters/%s/test" % cid, headers=H, json={})
    j = r.get_json() or {}
    check("测试连接成功", r.status_code == 200 and j.get("ok"), r.get_data(as_text=True)[:300])
    check("记录了指纹", str(j.get("fingerprint", "")).startswith("SHA256:"))
    check("workdir 存在", j.get("workdir_exists") is True)
    check("找到 run.py", j.get("allele_found") is True)
    check("第一次连接记录了指纹", j.get("fingerprint_new") is True, j.get("fingerprint_new"))
    j2 = client.post("/api/clusters/%s/test" % cid, headers=H, json={}).get_json() or {}
    check("第二次连接指纹不变", j2.get("fingerprint_new") is False, j2.get("fingerprint_new"))

    print("\n4. 上传 / 执行 / 路径限制")
    r = client.post("/api/clusters/%s/upload" % cid, headers=H,
                    json={"dir": WORKDIR + "/p/01.script",
                          "files": [{"name": "hello.sh", "content": "#!/usr/bin/env bash\necho HELLO_OK\n"}]})
    check("上传成功", r.status_code == 200, r.get_data(as_text=True)[:200])
    check("文件落盘", Path(WORKDIR, "p/01.script/hello.sh").is_file())
    r = client.post("/api/clusters/%s/exec" % cid, headers=H,
                    json={"dir": WORKDIR + "/p/01.script", "action": "bash", "script": "hello.sh"})
    j = r.get_json()
    check("执行返回 0", j.get("exit_code") == 0, j)
    check("看到脚本输出", "HELLO_OK" in j.get("output", ""))
    r = client.post("/api/clusters/%s/exec" % cid, headers=H,
                    json={"dir": WORKDIR + "/p/01.script", "action": "bash", "script": "hello.sh", "args": ["--evil"]})
    check("不认识的参数被拒", r.status_code == 400, r.get_data(as_text=True)[:120])
    r = client.post("/api/clusters/%s/upload" % cid, headers=H,
                    json={"dir": "/tmp/outside", "files": [{"name": "x.sh", "content": "echo 1\n"}]})
    check("工作路径之外上传被拒", r.status_code == 400, r.get_data(as_text=True)[:120])
    r = client.post("/api/clusters/%s/tail" % cid, headers=H, json={"path": "/etc/passwd"})
    check("工作路径之外读文件被拒", r.status_code == 400)
    r = client.post("/api/clusters/%s/upload" % cid, headers=H,
                    json={"dir": WORKDIR + "/p", "files": [{"name": "../up.sh", "content": "x"}]})
    check("非法文件名被拒", r.status_code == 400)

    print("\n5. 结果摘要端点")
    base = Path(WORKDIR, "p/02.work/express_out")
    (base / "5-express").mkdir(parents=True, exist_ok=True)
    (base / "5-express/gene_counts.txt").write_text(
        "GeneID\tCounts\tTPM\nG1\t10\t100.0\nG2\t0\t0\nG3\t5\t50.0\n")
    (base / "5-express/transcript_counts.txt").write_text("TranscriptID\tCounts\nT1\t10\nT2\t5\n")
    (base / "5-express/trans2gene.txt").write_text("TXNAME\tGENEID\tLength\nT1\tG1\t100\n")
    (base / "5-express/trans2trans.txt").write_text("representative_transcript\ttranscript_group\nT1\tT1\n")
    (base / "homoeologous_groups/Chr1").mkdir(parents=True, exist_ok=True)
    (base / "homoeologous_groups/Chr1/Chr1_transcript_ids.txt").write_text("T1\n")
    (base / "homoeologous_groups/Chr1/transcript_counts.txt").write_text("T1\t10\n")
    (base / "homoeologous_groups/tmp").mkdir(parents=True, exist_ok=True)
    (base / "homoeologous_groups.ok").write_text("OK\n")
    r = client.post("/api/clusters/%s/summary" % cid, headers=H, json={"dir": str(base)})
    j = r.get_json() or {}
    check("summary 成功", r.status_code == 200 and j.get("ok"), r.get_data(as_text=True)[:300])
    s = j.get("summary", {})
    check("基因行数=3", s.get("gene", {}).get("rows") == 3, s.get("gene"))
    check("非零基因=2", s.get("gene", {}).get("nonzero") == 2)
    check("只统计真实同源组", [g["name"] for g in s.get("groups", [])] == ["Chr1"], s.get("groups"))
    check("ok_flag 识别", s.get("ok_flag") is True)
    r = client.post("/api/clusters/%s/summary" % cid, headers=H, json={"dir": "/etc"})
    check("工作路径之外 summary 被拒", r.status_code == 400)

    print("\n6. 输入校验与脱敏")
    check("路径含 .. 被拒", not easyae.sanitize_patch({"workDir": "/a/../b"}))
    check("超范围线程被拒", not easyae.sanitize_patch({"threads": "9999"}))
    check("未知字段被丢弃", easyae.sanitize_patch({"evil": "1"}) == {})
    ok = easyae.sanitize_patch({"threads": "12", "delimiter": "g", "sampling": "0.1 0.5 1"})
    check("合法字段保留", ok.get("threads") == "12" and ok.get("delimiter") == "g")
    check("非法分隔符被拒", not easyae.sanitize_patch({"delimiter": "a b"}))
    red = easyae.redact("password=hunter2 token: abc123 x@y.com sk-ABCDEFGH12345")
    check("密码被打码", "hunter2" not in red, red)
    check("邮箱被打码", "x@y.com" not in red)
    check("sk- 被打码", "ABCDEFGH12345" not in red)

    print("\n7. 404")
    r = client.post("/api/clusters/nope/test", headers=H, json={})
    check("不存在的连接返回 404", r.status_code == 404)
    r = client.get("/favicon.ico")
    check("favicon 不报 500", r.status_code in (204, 404), r.status_code)

    print("\n8. 页面渲染与私钥解析（回归）")
    import re as _re
    r = client.get("/")
    page = r.get_data(as_text=True)
    check("首页 200", r.status_code == 200)
    check("meta 里的令牌被替换", 'content="test-token"' in page)
    # 前端靠这个常量判断"是不是直接打开静态文件"; 全局替换会把它一起改掉, 导致永远显示"只读预览"
    check("JS 里的 PLACEHOLDER 保持原样", "const PLACEHOLDER = '__EASYAE_TOKEN__';" in page)
    for tid in ("tpl-config", "tpl-run", "tpl-submit", "tpl-deploy", "tpl-env", "tpl-readlen",
                "tpl-install", "tpl-selftest-py"):
        check("模板 " + tid + " 在页面里", ('id="%s"' % tid) in page)
    # 构建时模板紧跟 <script> 标签, 多一个换行会让 run 脚本第一行变空行, sbatch 拒收
    m = _re.search(r'<script type="text/plain" id="tpl-run">(.*?)</script>', page, _re.S)
    check("tpl-run 开头就是 shebang", bool(m) and m.group(1).startswith("#!/usr/bin/env bash"),
          repr(m.group(1)[:20]) if m else "no match")
    check("loadTemplates 读取 tpl-readlen", "tpl('tpl-readlen')" in page)
    check("环境与测试页在导航里", 'href="#setup"' in page and 'id="v-setup"' in page)
    check("loadSetupTemplates 读取 install/selftest", "tpl('tpl-install')" in page and "tpl('tpl-selftest-py')" in page)
    check("隐藏属性不会被 display 规则覆盖",
          _re.search(r"\[hidden\]\s*\{\s*display:\s*none\s*!important", page) is not None)

    import io as _io
    k = paramiko.RSAKey.generate(2048)
    buf = _io.StringIO()
    k.write_private_key(buf)
    try:
        parsed = easyae.load_pkey(buf.getvalue(), "")
        check("能解析 PEM 私钥", parsed.get_name().startswith("ssh-rsa"), parsed.get_name())
    except Exception as e:  # noqa: BLE001
        check("能解析 PEM 私钥", False, "%s: %s" % (type(e).__name__, e))
    try:
        easyae.load_pkey("not a key", "")
        check("坏私钥会报错", False)
    except easyae.ApiError:
        check("坏私钥会报错", True)

    check("AI 填表不能改 preCmd", easyae.sanitize_patch({"preCmd": "export X=1"}, allow_text=False) == {})
    check("手动 patch 仍可带 preCmd", easyae.sanitize_patch({"preCmd": "export X=1"}).get("preCmd") == "export X=1")

    # 诊断日志: 只取最近一次作业; 旧作业的报错不能压过刚成功的新作业
    class _FakeS:
        def __init__(self, listing, tails):
            self.listing, self.tails = listing, tails

        def run(self, cmd, timeout=30):
            if "-printf" in cmd:
                return 0, self.listing
            for path, text in self.tails:
                if path in cmd:
                    return 0, text
            return 0, ""

    listing = "\n".join([
        "1700000300.0 /proj/04.log/slurm-200.out",
        "1700000299.0 /proj/04.log/slurm-200.err",
        "1700000298.0 /proj/04.log/pipeline_X.log",
        "1700000100.0 /proj/04.log/slurm-100.out",
        "1700000099.0 /proj/04.log/slurm-100.err",
    ])
    fake = _FakeS(listing, [
        ("/proj/04.log/slurm-200.out", "Pipeline completed successfully"),
        ("/proj/04.log/slurm-200.err", ""),
        ("/proj/04.log/pipeline_X.log", "Step 4: Merging results..."),
        ("/proj/04.log/slurm-100.out", "python: can't open file '/public/home/yourname/run.py'"),
        ("/proj/04.log/slurm-100.err", "No such file"),
    ])
    picked = easyae.collect_logs(fake, "/proj")
    check("API Key 拒绝中文/空格", not easyae.api_key_ok("sk-abc为123") and not easyae.api_key_ok("sk abc"))
    check("API Key 接受正常 sk-", easyae.api_key_ok("sk-1234567890abcdef"))

    check("诊断只取最近一次作业", bool(picked) and all(
        ("slurm-200" in p) or ("pipeline_X" in p) for p, _ in picked),
        str([p for p, _ in picked]))

    print()
    if FAILED:
        print("失败 %d 项: %s" % (len(FAILED), ", ".join(FAILED)))
        return 1
    print("全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
