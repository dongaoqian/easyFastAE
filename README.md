# easyFastAE

**Allele-Express 的图形助手** —— 填表生成 `config.ini` 和作业脚本，通过 SSH 部署到你自己的集群，
提交、看日志、读回结果统计和 QC 图。集群上不需要安装本工具。

上游项目：[Allele-Express](https://github.com/xiaochen-eden/Allele-Express)（面向单倍型分辨组装的等位基因特异表达分析）。
本工具只做图形外壳，不复制、不修改它的代码。

界面是深色侧栏 + 内容区：IBM Plex 字体、青碧色强调色、常深色代码块、步骤时间线，
右上角可切换中文/英文（自动记住选择），并支持浅色/深色/跟随系统。
后端是本地 Flask + paramiko，前端是单文件（由 `src/` 拼装），只监听 `127.0.0.1`。

> 当前进展、验证记录、待办与已知风险见 **[PROGRESS.md](PROGRESS.md)**。

```
浏览器 (static/index.html, 由 src/ 拼装)
        │ fetch /api/*  + X-Token
        ▼
app.py  Flask + paramiko   ← 本机，完全不懂 Allele-Express
        │ SSH（密码/私钥 + 主机指纹 pinning）
        ▼
你的集群：上传脚本 → bash 部署脚本 → sbatch/qsub → squeue/qstat → tail 日志
        │
        └── 真正干活的是 Allele-Express_mod 的 scripts/run.py + R 脚本 + BLAST 之外的那套工具
```

## 快速开始

需要 Python 3.9+（只用于本工具本身）。依赖只有 flask / paramiko / cryptography。

```bash
cd easyAllele-Express_mod
./start.sh                     # 第一次会建 .venv 并装依赖，然后打开 http://127.0.0.1:8766
# 或者
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python app.py --open
```

不启动后端也能打开 `static/index.html`：生成脚本、检查清单、结果图预览可用；
登录服务器、读远端结果、AI 功能不可用。

## 八个页面

| 页面 | 作用 |
| --- | --- |
| **首页** | 这个工具做什么、核心算法（Reads Clustering / CSP Finder）、两行流程图、跑之前要确认什么 |
| **上游流程**（侧栏不显示，从首页流程图进入） | 0-ccs（ccs）→ 1-read_segmentation（skera）→ 2-split_QC（pbmm2 + bedtools）→ 3-demultiplex（lima）→ 4-refine（isoseq + bam2fasta），五步各自独立的单样本脚本，最终 FASTA 直接填给 5-express |
| **流程生成** | 左侧表单 → 右侧实时给出 `config.ini`、`run_alleleexpress.sh`、`deploy_alleleexpress.sh`、`submit.sh`、环境安装参考；顶部是检查清单 |
| **集群连接** | 保存 SSH（密码或私钥），测试连接时自动探测 SLURM/SGE/PBS、队列、工作路径、`scripts/run.py`、conda 环境；TOFU 记录主机指纹 |
| **环境与测试** | 一键生成并执行 conda 环境安装脚本；生成一份微型数据（2 个同源组 / 12 个基因 / 300 条 reads）真跑一遍 5-express，确认环境可用 |
| **结果与 QC** | 在服务器上跑一个只用标准库的汇总脚本，把基因/转录本计数、TPM 中位数、同源组、Top 基因读回来并用 canvas 画图；不下载大表 |
| **AI 助手** | 一句话填表 / 检查环境 / 诊断最近一次失败 / 一键跑完整流程（部署、提交、重试每步都要点批准） |
| **AI 设置** | 保存 DeepSeek API Key、Base URL、模型、CA 证书 |

## 上游流程（0-ccs → 4-refine）

如果手上是原始数据，先在这一页做出 FLNC reads。五步各自是独立的单样本脚本，可以按需只跑其中几步：

```
subreads.bam --ccs--> ccs.bam --skera split--> segmented.bam --lima--> <样本>.fl.bam --isoseq refine--> <样本>.flnc.bam --bam2fasta--> <样本>.flnc.fasta
   0-ccs                1-read_segmentation      3-demultiplex            4-refine
                              └── pbmm2 + bedtools --> 覆盖度（2-split_QC）
```

| 步骤 | 脚本 | 默认输入 | 输出 |
| --- | --- | --- | --- |
| 0-ccs | `run_ccs.sh` | `subreads.bam` | `02.work/flnc/0-ccs/ccs.bam` |
| 1-read_segmentation | `run_read_segmentation.sh` | 0-ccs 的 `ccs.bam` | `1-read_segmentation/segmented.bam` |
| 2-split_QC | `run_split_QC.sh` | 1 的 `segmented.bam` | `2-split_QC/bed_base_coverage.txt` + 文字汇总 |
| 3-demultiplex | `run_demultiplex.sh` | 1 的 `segmented.bam` | `3-demultiplex/<样本>.fl.bam` |
| 4-refine | `run_refine.sh` | 3 的 `.fl.bam` | `4-refine/<样本>.flnc.bam` / `.flnc.fasta` |

- **输入自动串联**，也可以用表单里的「…输入（留空 = …）」把任一步指向已有的 BAM，跳过前面的步骤
- **0-ccs**：上游 config 用的是 ccs 3.x 写法（`--noPolish/--minPasses/--minSnr/--logFile/--reportFile`），
  生成时映射到 ccs 6.x（`--skip-polish/--min-passes/--min-snr/--log-file/--report-file`）。
  注意老版本 ccs（如 6.4.0）不认识 Revio 化学，装 SMRT Link 自带的新版 ccs 更稳
- **1-read_segmentation**：`skera split -j N --log-file split.txt <HiFi> <adapters.fa> segmented.bam`
- **2-split_QC**：`pbmm2 index` + `pbmm2 align --preset ISOSEQ` + `samtools view` 过滤 + `bedtools coverage -hist`。
  pbmm2 只认 `.fa/.fasta/.fna` 扩展名，脚本会先软链一份 `ref_cds.fasta`；上游的两张 QC 图由编译代码生成，本工具不复现
- **3-demultiplex**：`lima --isoseq --peek-guess`。lima 按 barcode 对输出 `<样本>.fl.<5p>--<3p>.bam`，
  脚本挑 reads 最多的一对软链成 `<样本>.fl.bam`；新版 Revio BAM 需要 lima ≥ 2.11（本集群用 `~/software/bin/lima` 2.12）
- **4-refine**：`isoseq refine --require-polya` + `cphasing-rs bam2fasta`（退回 `bam2fasta`、`samtools fasta`）
- 最终 `<工作目录>/<项目>/02.work/flnc/4-refine/<样本>.flnc.fasta` 直接填到「流程生成 → FLNC reads FASTA」

## 生成的目录布局

```
<工作目录>/<项目>/
├── 00.data/                          # 预留
├── 01.script/
│   ├── config.ini                    # 按官方格式生成（8 个段）
│   ├── easyae_env.sh                 # 环境激活（micromamba/mamba/conda）
│   ├── run_alleleexpress.sh          # 带 SBATCH/SGE/PBS 头的主流程脚本
│   └── submit.sh                     # 预览 / --go 提交
├── 02.work/express_out/              # run.py -o 的输出
│   ├── homoeologous_groups/          # 每个同源组一个目录（SAM、计数）
│   ├── homoeologous_groups.ok        # 存在则跳过 mmseqs+minimap2 预比对
│   ├── 5-express/                    # gene_counts.txt / transcript_counts.txt / trans2gene / trans2trans
│   └── pipeline.log
├── 03.result/01.express/
│   ├── table/                        # 四张表 + md5.txt + line_counts.txt
│   └── figure/                       # QC 图（可选）
└── 04.log/                           # slurm-%j.out/err、pipeline_<样本>_<时间>.log
```

`deploy_alleleexpress.sh` 只做五个动作：建目录 → 写四个脚本 → 检查软件/R 包/参考数据/分隔符 → 打印目录 → 预览提交命令。
**它不会提交作业。** 提交要显式 `bash 01.script/submit.sh --go`。

## 与 Allele-Express_mod 的对应关系（读取源码后的结论）

当前 `scripts/MAS_workflow.py` **只实现了 `ref_transcript_quant`（5-express）**：

- `[module_availability]` 里其它 6 个模块即使写成 `true` 也不会执行（代码里没有对应分支）
- 真正被读取的键只有：`[ref_data] ref_gtf`、`ref_transcript`；`[5-express] threads`、`delimiter`、`flnc_fa_file`、`r_script_path`
- `ref_cds`、`ref_genome`、`sampling_proportions`、`mmseqs2_env_path` 会写进 config（保持同构），但本版本不读取；
  `[6-AlleleFinder]` 已从生成的 config 中移除（该模块在本版本没有实现，界面也不再提供）；
  `mmseqs` 必须能从 `PATH` 调用 —— 所以生成的环境脚本负责把 conda 环境放进 PATH
- `sam_stat.py` / `sample_saturability_plot.py` 在源码里被 import 但从未调用；
  本工具把它们挂成**可选的 QC 步骤**（`EASYAE_QC=0` 可关）
- 上游 `High_quality_full_length_reads_plot.py` 是**逐行**读 FASTA 的：每个序列行被当成一条 read
  （`len(line)` 或行尾数字），多行折行的 FASTA 长度会算错；行宽一致时内嵌小图的 `binwidth=20`
  还会让 numpy 抛 `ValueError: bins must be positive`。
  所以本工具随 `01.script/plot_read_lengths.py` 附了一个按记录累加长度的版本，QC 步骤用的是它
- 第 1 步的产物带 `homoeologous_groups.ok` 标记，重跑会复用已有比对缓存

另外请注意上游的一个命名习惯：`gene_counts.txt` 里的 `TPM` 列实际是
`counts / sum(counts) * 1e6`（基因层面，未做长度归一），这是原版的计算方式，本工具不改它，但你在解释结果时要知道这一点。

## 安全模型

- 只监听 `127.0.0.1`；每次启动生成随机 token，所有 `/api/*` 校验 `X-Token` + Host 白名单 + 同源 Origin
- 密码、私钥、API Key 用 Fernet 加密存 `~/.easyae/data.json`（`EASYAE_HOME` 可改），密钥同目录 600
- 服务器指纹首次记录、变化即拒绝；编辑连接里可显式重录
- **没有任意命令执行**：只有三种动作 —— 用 bash 运行白名单目录里的脚本、后台运行脚本、用调度系统提交脚本；
  参数白名单只有 `--go`；所有路径必须落在连接的工作路径之内
- AI 只返回经过白名单校验的表单字段（枚举/区间/路径正则），不产生命令；诊断前日志会打码 password/token/sk-/邮箱

## 测试

```bash
# 1) 生成逻辑：占位符、脚本语法、config 可解析
node tests/gen_test.mjs

# 2) 后端：本地假 SSH 服务器 + Flask test client
.venv/bin/python tests/test_backend.py

# 3) 用一份 JSON 配置直接生成一个真实项目（可选）
node tests/make_project.mjs '{"project":"p","workDir":"/tmp/x", ...}'

# 4) AI 链路：不需要真 Key，起一个兼容 mock（另开一个终端）
.venv/bin/python tests/mock_deepseek.py 8899
# 然后在“AI 设置”里把 Base URL 填 http://127.0.0.1:8899，Key 随便填非空
# 请求会记录到 tests/mock_requests.log，可核对脱敏与 JSON 格式
```

实测（2026-11-27，v0.2.0）：

- `node tests/gen_test.mjs`：全部通过（含部署/上游流程/安装/自检脚本的 `bash -n`、
  8 段 config 的 configparser 解析、heredoc 注入拦截、安装与自检脚本的占位符检查）
- `.venv/bin/python tests/test_backend.py`：全部通过（鉴权、上传、执行、路径限制、摘要、脱敏、指纹、
  页面令牌与 `PLACEHOLDER` 共存、私钥解析、AI 不能改 `preCmd`）
- 真浏览器：六个页面 + 弹窗/标签页/文件浏览/只读模式全部点过
- 真实集群（SLURM）：连接、部署（13 项环境检查全过）、`sbatch` 探针作业、结果摘要
- 环境与测试页：自检真跑 5-express（四张表各 12 行）；安装脚本在已有环境上完成 6 项依赖验证
- 上游流程：3-demultiplex（290 万条 FL reads）与 4-refine（256 万条 FLNC reads）的产物 md5
  与 9 月生产结果一致；1-read_segmentation 与 2-split_QC 用模拟 concatemer/segment 跑通
- AI 链路：真实 DeepSeek（`deepseek-chat`）下填表、环境检查、诊断、一键流程全通：
  填表只改差异字段 → 部署 → 提交（作业 5935987）→ 监控 → 摘要（36,696 基因 / 5 同源组）
  （`deepseek-chat` 与 `deepseek-flash` 都验证过；连接测试已放宽 token 上限，模型暂时不返回文本也算连通）

实测（本机，2026-11-26）：

- 端到端：用拟南芥 7 倍体测试数据（A.genes.gtf / A.trans.fasta / A.simulated_ISO-seq_reads.fa），
  复用 `test/data/homoeologous_groups` 预比对缓存，`bash 01.script/submit.sh --go` 跑通：
  - 主流程约 40–65 秒（5 个同源组并行定量；不含首次 mmseqs+minimap2 预比对）
  - `03.result/01.express/table/` 的 `gene_counts.txt` / `transcript_counts.txt` / `trans2gene.txt` / `trans2trans.txt`
    与 `test/expected_output/5-express/` **逐字节一致（md5 相同）**
  - QC：`mapping_stats.txt`（413,068 条比对，唯一比对率 80.02%）、`saturation_curve.png`、
    `read_length_distribution.png`（413,068 条记录，中位读长 1,350 bp，6 秒完成）

## 已知限制

- 一次一个样本（Allele-Express 本身就是单样本定量）
- 只包装已实现的 5-express；其它模块需要上游补代码
- **0-ccs 已实现、未实测**：本机 ccs 6.4.0 不接受合成的 subreads BAM（Revio 化学报 `map::at`，
  Sequel II 化学报 `cannot convert type boost::blank`），需要用真实 subreads + SMRT Link 自带的新版 ccs 验证
- `local` 调度就是前台运行，长样本请用 slurm/sge/pbs
- 结果页只读表头和统计量，不做差异表达/可视化探索（可以后续加）
- QC 里的饱和度曲线会把整个 `trans_depth.txt` 读进内存再按比例抽样；这个文件是 10 bp 滑窗，
  大基因组上可能几个 GB，跑之前确认内存够（`EASYAE_QC=0` 可整体关掉 QC 图）
- **远端 PATH**：远端命令走非登录 `bash -c`（避免 `.bashrc` 的配额横幅），程序会自动补一批常见的
  slurm/pbs/sge/conda 目录；如果你的 `sbatch`/`conda` 不在这些位置，在表单“额外环境命令”里 `export PATH=...`
- **工作路径限制是字符串前缀比较**，不解析软链接；不要用 `--host 0.0.0.0` 把服务暴露给别人
- Windows 上请用 `start.bat`（未验证）

## 许可

MIT。easyFastAE 是 Allele-Express 的独立图形前端，不包含也不修改上游代码；
上游项目按它自己的 MIT 许可分发。
