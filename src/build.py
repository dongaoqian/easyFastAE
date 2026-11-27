#!/usr/bin/env python3
"""把 src/ 下的各部分合并成单个 static/index.html。python src/build.py"""
import base64
import json
from pathlib import Path

S = Path(__file__).resolve().parent


def r(name):
    return (S / name).read_text(encoding="utf8")


def datauri(name, mime="image/jpeg"):
    """图片内联成 data URI：程序只提供 / 一个页面，没有静态资源路由。"""
    p = S / "assets" / name
    assert p.is_file(), "缺少图片: " + str(p)
    return "data:%s;base64,%s" % (mime, base64.b64encode(p.read_bytes()).decode("ascii"))


IMG = {"@@IMG_ALGORITHM@@": datauri("algorithm.jpg")}


def sub(text):
    for k, v in IMG.items():
        text = text.replace(k, v)
    return text


head = r("head.html").rstrip() + '\n<meta name="easyae-token" content="__EASYAE_TOKEN__">\n'

css = r("style.css")
body = (r("nav.html") + '<div class="main-col">\n<main>\n'
        + r("home.html") + r("cfg.body.html") + r("flnc.html") + r("clusters.html") + r("setup.html")
        + r("results.html") + r("assistant.html") + r("ai.html")
        + '</main>\n' + r("foot.html") + '</div>\n')

html = sub(head + "<style>" + css + "</style>\n<div class=\"app\">\n" + body + "</div>\n")

for tid, fname in (("tpl-config", "tpl-config.txt"), ("tpl-run", "tpl-run.txt"),
                   ("tpl-submit", "tpl-submit.txt"), ("tpl-deploy", "tpl-deploy.txt"),
                   ("tpl-env", "tpl-env.txt"), ("tpl-readlen", "plot_read_lengths.py"),
                   ("tpl-flnc-ccs", "tpl-flnc-ccs.txt"),
                   ("tpl-flnc-seg", "tpl-flnc-seg.txt"),
                   ("tpl-flnc-qc", "tpl-flnc-qc.txt"),
                   ("tpl-flnc-demux", "tpl-flnc-demux.txt"),
                   ("tpl-flnc-refine", "tpl-flnc-refine.txt"),
                   ("tpl-flnc-deploy", "tpl-flnc-deploy.txt"),
                   ("tpl-install", "tpl-install.txt"),
                   ("tpl-selftest-py", "selftest.py")):
    text = r(fname)
    assert "</script>" not in text, fname
    # 模板内容紧贴 <script> 标签, 不要在 '>' 后加换行: 那个换行会成为 textContent 的第一个字符,
    # 导致生成的 run_alleleexpress.sh 第一行是空行, sbatch 会拒绝("first line must start with #!")
    html += '<script type="text/plain" id="%s">%s\n</script>\n' % (tid, text.rstrip())

en_path = S / "i18n" / "en.json"
i18n_js = r("i18n.js").replace("/*I18N_EN*/{}/*END*/",
                               json.dumps(json.loads(en_path.read_text(encoding="utf8")), ensure_ascii=False))
js_order = ["core.js", "flnc.js", "setup.js", "results.js", "ui-common.js", "ui-gen.js", "ui-flnc.js",
            "ui-setup.js", "ui-clusters.js", "ui-results.js", "ui-agent.js", "ui-ai.js"]
js = i18n_js + "\n" + "\n".join(r(f) for f in js_order)
html += "<script>\n" + js + "\n</script>\n"

standalone = (
    '<!doctype html>\n<html lang="zh-CN"><head>\n'
    + head + "<style>" + css + "</style>\n</head><body>\n"
    + html.split("</style>\n", 1)[1] + "</body></html>\n"
)

out = S.parent / "static" / "index.html"
out.write_text(standalone, encoding="utf8")
print("static/index.html", len(standalone.encode("utf8")) // 1024, "KB")
