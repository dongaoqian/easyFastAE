#!/usr/bin/env python3
"""Allele-Express_mod 结果汇总 (只用标准库, 可以在任何 python3 上运行)。

用法: summarize_results.py <express_output_dir> [--top N]
输出: 一段 JSON 到 stdout; 出错时写 stderr 并以非 0 退出。
"""
import json
import math
import os
import sys


def read_two_col(path, has_header=True):
    """读取 ID<TAB>数值 的表, 返回 [(id, value)]; 文件不存在返回 []。"""
    rows = []
    if not os.path.isfile(path):
        return rows
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        first = True
        for line in fh:
            line = line.rstrip("\n")
            if not line:
                continue
            parts = line.split("\t")
            if first and has_header:
                first = False
                continue
            first = False
            if len(parts) < 2:
                continue
            try:
                rows.append((parts[0], float(parts[1])))
            except ValueError:
                continue
    return rows


def read_gene_table(path):
    """gene_counts.txt: GeneID Counts TPM"""
    rows = []
    if not os.path.isfile(path):
        return rows
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        first = True
        for line in fh:
            line = line.rstrip("\n")
            if not line:
                continue
            parts = line.split("\t")
            if first:
                first = False
                if parts[0] == "GeneID":
                    continue
            if len(parts) < 2:
                continue
            try:
                counts = float(parts[1])
                tpm = float(parts[2]) if len(parts) > 2 else 0.0
            except ValueError:
                continue
            rows.append((parts[0], counts, tpm))
    return rows


def count_lines(path):
    if not os.path.isfile(path):
        return None
    n = 0
    with open(path, "rb") as fh:
        for _ in fh:
            n += 1
    return n


def pct(sorted_vals, q):
    if not sorted_vals:
        return 0.0
    i = min(len(sorted_vals) - 1, max(0, int(round(q * (len(sorted_vals) - 1)))))
    return sorted_vals[i]


def histogram(values, lo, hi, bins):
    h = [0] * bins
    if hi <= lo:
        return [lo, hi, h]
    for v in values:
        if v < lo:
            idx = 0
        elif v >= hi:
            idx = bins - 1
        else:
            idx = int((v - lo) / (hi - lo) * bins)
        h[idx] += 1
    return [lo, hi, h]


def summarize(outdir, top_n=20):
    res = {"outdir": os.path.abspath(outdir), "sample": os.path.basename(os.path.abspath(outdir))}
    express = os.path.join(outdir, "5-express")
    res["express_dir"] = express
    res["ok_flag"] = os.path.isfile(os.path.join(outdir, "homoeologous_groups.ok"))

    genes = read_gene_table(os.path.join(express, "gene_counts.txt"))
    res["gene"] = {
        "rows": len(genes),
        "nonzero": sum(1 for _, c, _ in genes if c > 0),
        "sum_counts": round(sum(c for _, c, _ in genes), 3),
        "sum_tpm": round(sum(t for _, _, t in genes), 3),
    }
    tpms = sorted(t for _, _, t in genes)
    res["gene"]["tpm_p50"] = round(pct(tpms, 0.5), 3)
    res["gene"]["tpm_p90"] = round(pct(tpms, 0.9), 3)
    res["gene"]["tpm_max"] = round(tpms[-1], 3) if tpms else 0.0
    res["gene"]["top"] = [{"id": gid, "counts": round(c, 3), "tpm": round(t, 3)}
                          for gid, c, t in sorted(genes, key=lambda r: (-r[2], r[0]))[:top_n]]

    # TPM 分布: log10(TPM+1) 的直方图, 供前端画图
    logs = [math.log10(t + 1.0) for t in tpms]
    res["gene"]["tpm_hist"] = histogram(logs, 0.0, max(6.0, (max(logs) if logs else 6.0)), 30)

    txs = read_two_col(os.path.join(express, "transcript_counts.txt"))
    res["transcript"] = {
        "rows": len(txs),
        "nonzero": sum(1 for _, c in txs if c > 0),
        "sum_counts": round(sum(c for _, c in txs), 3),
    }
    res["transcript"]["top"] = [{"id": tid, "counts": round(c, 3)}
                               for tid, c in sorted(txs, key=lambda r: (-r[1], r[0]))[:top_n]]

    res["mapping"] = {"trans2gene_rows": count_lines(os.path.join(express, "trans2gene.txt")),
                      "trans2trans_rows": count_lines(os.path.join(express, "trans2trans.txt"))}

    groups = []
    gdir = os.path.join(outdir, "homoeologous_groups")
    if os.path.isdir(gdir):
        for name in sorted(os.listdir(gdir)):
            sub = os.path.join(gdir, name)
            if not os.path.isdir(sub):
                continue
            # mmseqs 会在同目录留下 tmp/ r_tmp/ 等临时目录, 只认真正的同源组
            if not os.path.isfile(os.path.join(sub, name + "_transcript_ids.txt")):
                continue
            counts = read_two_col(os.path.join(sub, "transcript_counts.txt"))
            groups.append({"name": name, "tx": len(counts), "sum_counts": round(sum(c for _, c in counts), 3)})
    res["groups"] = groups

    files = []
    if os.path.isdir(express):
        for name in sorted(os.listdir(express)):
            p = os.path.join(express, name)
            if os.path.isfile(p):
                files.append({"name": name, "bytes": os.path.getsize(p)})
    res["files"] = files

    logp = os.path.join(outdir, "pipeline.log")
    res["pipeline_log"] = {"path": logp, "bytes": os.path.getsize(logp)} if os.path.isfile(logp) else None
    return res


def main(argv):
    if len(argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    outdir = argv[1]
    top_n = 20
    if "--top" in argv:
        try:
            top_n = max(1, min(200, int(argv[argv.index("--top") + 1])))
        except (IndexError, ValueError):
            pass
    if not os.path.isdir(outdir):
        sys.stderr.write("目录不存在: %s\n" % outdir)
        return 2
    json.dump(summarize(outdir, top_n), sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
