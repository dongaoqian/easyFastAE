#!/usr/bin/env python3
"""easyFastAE 环境自检：生成一份微型数据，真跑一遍 5-express，验证环境是否可用。

用法（在已激活目标 conda 环境、且 Allele-Express 可用的 shell 里）:
    python selftest.py <allele_home> <work_dir> [threads]

产物在 <work_dir>/selftest/：
    ref.trans.fasta   参考转录本（2 个同源组，每组 6 个基因）
    ref.genes.gtf     对应注释（第 1 列 Chr1gA / Chr2gA，delimiter=g）
    reads.fa          300 条模拟 FLNC reads（1% 替换错误）
    config.ini        只开 ref_transcript_quant
    out/              run.py 的输出（应出现 5-express 四张表）

最后一行输出 SELFTEST_JSON {...}，供界面解析。
"""
import json
import os
import random
import subprocess
import sys

ALLELE_HOME = os.path.abspath(sys.argv[1])
WORK = os.path.abspath(sys.argv[2])
THREADS = sys.argv[3] if len(sys.argv) > 3 else "2"

random.seed(20261127)
BASES = "ACGT"
GROUPS = ["Chr1gA", "Chr2gA"]
GENES_PER_GROUP = 6
READS = 300

CONFIG = """[module_availability]
subreads_to_hifi = false
read_segmentation = false
split_QC = false
demultiplex = false
refine = false
ref_transcript_quant = true

[ref_data]
ref_cds =
ref_genome =
ref_gtf = {ref_gtf}
ref_transcript = {ref_trans}

[0-ccs]
minPasses = 1
minLength = 300
minSnr = 4
maxLength = 10000
minrq = 0.9
threads = {threads}
input_file = ""
user_parameters =

[1-read_segmentation]
primer_file = ""
input_file = ""
threads = {threads}

[2-split_QC]
threads = {threads}
cds_sample_number = 50000

[3-demultiplex]
input_file =
primer_file2 =
threads = {threads}
user_parameters =

[4-refine]
input_file =
primer_file2 =
threads = {threads}
min_polya_length = 20
minrq = -1

[5-express]
threads = {threads}
delimiter = g
sampling_proportions = "0.5 1.0"
flnc_fa_file = {reads}
mmseqs2_env_path =
r_script_path = {r_scripts}
"""


def rand_seq(n):
    return "".join(random.choice(BASES) for _ in range(n))


def mutate(seq, rate=0.01):
    out = []
    for ch in seq:
        if random.random() < rate:
            out.append(random.choice(BASES.replace(ch, "")))
        else:
            out.append(ch)
    return "".join(out)


def main():
    d = os.path.join(WORK, "selftest")
    os.makedirs(d, exist_ok=True)
    fa = os.path.join(d, "ref.trans.fasta")
    gtf = os.path.join(d, "ref.genes.gtf")
    reads = os.path.join(d, "reads.fa")
    cfg = os.path.join(d, "config.ini")
    outdir = os.path.join(d, "out")

    seq_by_id = {}
    transcripts = []          # (tid, gid, seqname, length)
    with open(fa, "w", encoding="utf8") as f:
        for seqname in GROUPS:
            for k in range(1, GENES_PER_GROUP + 1):
                tid = "%sg%05d.t1" % (seqname, k)
                gid = "%sg%05d" % (seqname, k)
                seq = rand_seq(random.randint(800, 1200))
                seq_by_id[tid] = seq
                transcripts.append((tid, gid, seqname, len(seq)))
                f.write(">%s\n%s\n" % (tid, seq))

    with open(gtf, "w", encoding="utf8") as f:
        for tid, gid, seqname, length in transcripts:
            f.write("\t".join([seqname, "selftest", "exon", "1", str(length), ".", "+", ".",
                               'gene_id "%s"; transcript_id "%s";' % (gid, tid)]) + "\n")

    with open(reads, "w", encoding="utf8") as f:
        for i in range(READS):
            tid = random.choice(transcripts)[0]
            seq = seq_by_id[tid]
            end = random.randint(400, len(seq))
            f.write(">read%d\n%s\n" % (i + 1, mutate(seq[:end])))

    with open(cfg, "w", encoding="utf8") as f:
        f.write(CONFIG.format(ref_gtf=gtf, ref_trans=fa, reads=reads, threads=THREADS,
                              r_scripts=os.path.join(ALLELE_HOME, "scripts")))

    python = sys.executable
    run_py = os.path.join(ALLELE_HOME, "scripts", "run.py")
    result = {"ok": False, "steps": [], "counts": {}, "error": "", "data_dir": d}
    if not os.path.isfile(run_py):
        result["error"] = "找不到 " + run_py
        print("SELFTEST_JSON " + json.dumps(result, ensure_ascii=False))
        return 1

    proc = subprocess.run([python, run_py, "--config", cfg, "-o", outdir],
                          capture_output=True, text=True)
    result["run_exit"] = proc.returncode
    result["run_tail"] = (proc.stdout + proc.stderr)[-1500:]
    if proc.returncode != 0:
        result["error"] = "run.py 退出码 %d" % proc.returncode
        print("SELFTEST_JSON " + json.dumps(result, ensure_ascii=False))
        return 1

    ok_all = True
    for t in ("gene_counts.txt", "transcript_counts.txt", "trans2gene.txt", "trans2trans.txt"):
        p = os.path.join(outdir, "5-express", t)
        n = 0
        if os.path.isfile(p):
            with open(p, encoding="utf8", errors="replace") as fh:
                n = max(0, sum(1 for _ in fh) - 1)
        good = os.path.isfile(p) and n > 0
        result["counts"][t] = n
        result["steps"].append({"name": t, "rows": n, "ok": good})
        ok_all = ok_all and good
    result["ok"] = ok_all
    if not ok_all:
        result["error"] = "四张表有缺失或为空"
    print("SELFTEST_JSON " + json.dumps(result, ensure_ascii=False))
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
