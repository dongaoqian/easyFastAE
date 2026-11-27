#!/usr/bin/env python3
"""按 FASTA 记录统计读长并画图 (easyFastAE 自带)。

上游 scripts/High_quality_full_length_reads_plot.py 是逐行读 FASTA 的：它把每个序列行
当成一条 read（取 len(line) 或行尾数字），多行折行的 FASTA 会被算错，行宽一致时
内嵌小图的 binwidth=20 还会让 numpy 抛 "bins must be positive"。这个脚本按记录累加长度。

用法: python plot_read_lengths.py <reads.fa[.gz]> <out.png> [--max-reads N]
"""
import gzip
import os
import sys


def read_lengths(path, max_reads=0):
    opener = gzip.open if path.endswith(".gz") else open
    lengths = []
    name = None
    cur = 0
    with opener(path, "rt", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if line.startswith(">"):
                if name is not None:
                    lengths.append(cur)
                    if max_reads and len(lengths) >= max_reads:
                        return lengths
                name = line[1:].strip().split()[0] if line.strip() else ""
                cur = 0
            elif name is not None:
                cur += len(line.strip())
    if name is not None:
        lengths.append(cur)
    return lengths


def pct(sorted_vals, q):
    if not sorted_vals:
        return 0
    i = min(len(sorted_vals) - 1, max(0, int(round(q * (len(sorted_vals) - 1)))))
    return sorted_vals[i]


def main(argv):
    if len(argv) < 3:
        sys.stderr.write(__doc__)
        return 2
    src, out = argv[1], argv[2]
    max_reads = 0
    if "--max-reads" in argv:
        try:
            max_reads = max(0, int(argv[argv.index("--max-reads") + 1]))
        except (IndexError, ValueError):
            pass
    if not os.path.isfile(src):
        sys.stderr.write("找不到输入文件: %s\n" % src)
        return 2

    lengths = read_lengths(src, max_reads)
    if not lengths:
        sys.stderr.write("没有读到任何 FASTA 记录\n")
        return 2
    lengths.sort()
    n = len(lengths)
    total = sum(lengths)
    print("reads=%d  min=%d  p25=%d  median=%d  p75=%d  p90=%d  max=%d  mean=%.1f" % (
        n, lengths[0], pct(lengths, .25), pct(lengths, .5), pct(lengths, .75),
        pct(lengths, .9), lengths[-1], total / n))

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except Exception as e:  # noqa: BLE001
        sys.stderr.write("没有 matplotlib，跳过画图（%s）\n" % e)
        return 0

    # 手工分箱, 不依赖 numpy; 长尾用等宽箱, 超过 p99 的并入最后一箱
    lo, hi = lengths[0], pct(lengths, .99)
    if hi <= lo:
        hi = lo + 1
    bins = 60
    w = (hi - lo) / bins
    counts = [0] * bins
    for v in lengths:
        idx = bins - 1 if v >= hi else int((v - lo) / w)
        counts[idx] += 1

    fig, ax = plt.subplots(figsize=(9, 5))
    xs = [lo + (i + 0.5) * w for i in range(bins)]
    ax.bar(xs, counts, width=w, color="#3C5488", edgecolor="#3C5488", linewidth=0.3)
    ax.set_xlabel("Read length (bp)")
    ax.set_ylabel("Number of reads")
    ax.set_title("FLNC read length distribution (n=%d)" % n)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(axis="y", color="#E6E6E6", linewidth=0.6)
    ax.set_axisbelow(True)
    note = "median %d bp · p90 %d bp · max %d bp" % (pct(lengths, .5), pct(lengths, .9), lengths[-1])
    ax.text(0.99, 0.95, note, transform=ax.transAxes, ha="right", va="top", fontsize=9, color="#555555")
    fig.tight_layout()
    os.makedirs(os.path.dirname(os.path.abspath(out)) or ".", exist_ok=True)
    fig.savefig(out, dpi=200)
    plt.close(fig)
    print("图已写出: %s" % out)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
