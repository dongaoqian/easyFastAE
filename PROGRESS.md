# easyFastAE 项目进展

> 更新时间：2026-11-27
> 版本：v0.2.0
> 一句话状态：**八个页面（含环境安装与自检）+ 中英文切换 + 核心算法示意图；
> 真实集群（cluster/login node）的 SSH/部署/sbatch/摘要、上游 3-demultiplex/4-refine 与 5-express、
> DeepSeek AI 助手（填表/环境检查/诊断/一键流程）都在真机验证过。
> 仍未验证：Windows、0-ccs 的真实 subreads。**

---

## 1. 目标与边界

**目标**：给加速版 `Allele-Express` 做无代码图形界面——填表生成 `config.ini` 和作业脚本，
通过 SSH 部署到用户自己的集群，提交、看日志、读回结果统计与 QC 图。

**边界（有意为之）**：

- 配套的 Allele-Express 经过修改和加速；GUI 通过 `ALLELE_HOME/scripts/run.py` 驱动它
- 不重写算法，不重新实现定量逻辑
- 后端不懂 Allele-Express：所有流程语义都在前端模板里，后端只是受限制的 SSH 执行代理
- 单样本、单模块（5-express）——与上游当前实现能力一致

---

## 2. 当前状态总览

| 模块 | 状态 | 证据 |
| --- | --- | --- |
| 后端 `app.py`（鉴权/存储/SSH/摘要/AI 代理） | ✅ 完成 | `tests/test_backend.py` 全过（含 8 项新增回归） |
| 配置与脚本生成（`core.js` + 5 个模板） | ✅ 完成 | `tests/gen_test.mjs` 全过 |
| 前端八个页面 | ✅ 真浏览器点过 | 首页/生成/上游流程/集群/环境与测试/结果/助手/设置 + 弹窗、标签页、文件浏览、只读模式 |
| 中英文切换 | ✅ 完成 | 中文原文作 key 的 i18n；英文模式下逐页扫过，除语言按钮和生成脚本外无残留中文 |
| 环境安装 / 自检页 | ✅ 真机跑通 | 已有环境：6 项依赖验证 DONE OK；自检：生成 12 基因数据跑 5-express，四张表各 12 行 |
| 上游 3-demultiplex / 4-refine | ✅ 真数据 | 2,905,195 FL reads / 2,560,571 FLNC reads，md5 与 9 月生产结果一致 |
| 上游 0-ccs / 1-seg / 2-split_QC | ⚠️ 1/2 用模拟数据跑通，0-ccs 未实测 | 200 条 concatemer → 414 segments → 438 hits / 94,770 覆盖行；ccs 6.4 不接受合成 BAM |
| 集群端汇总脚本 | ✅ 完成 | `test/test_output`、实跑输出、本次 UI 读取（36,696 基因） |
| 读长分布脚本（替代上游） | ✅ 完成 | 413,068 条记录，6 秒出图 |
| 端到端（部署→提交→定量→归档→QC） | ✅ 跑通 | 四张表与 `test/expected_output` md5 一致 |
| AI 助手（填表/环境检查/诊断/一键） | ✅ 全部真机验证 | 真实 DeepSeek（deepseek-chat）：填表差异 → 环境检查 → 一键部署/提交/监控/摘要跑通（作业 5935987） |
| 真实集群 SSH（非假服务器） | ✅ 已验证 | `cluster`(<cluster-host>, login node)：指纹、SLURM、14 个队列、micromamba 环境 |
| 真实部署 + 提交 | ✅ 已验证 | UI 部署脚本退出码 0；`sbatch` 探针作业 5932015 在 c145 跑完 |
| 真实 DeepSeek API | ✅ 已验证 | deepseek-chat 与 deepseek-flash：填表、诊断、一键流程；连接测试给了 256 token，空回复按连通处理 |
| Windows（`start.bat`） | ⚠️ 未验证 | 脚本已提供，未在 Windows 实机运行 |

---

## 3. 交付物与代码结构

```
easyFastAE/
├── app.py                  1,015 行   Flask + paramiko 后端
├── start.sh / start.bat              建 venv、装依赖、启动（默认 8766）
├── requirements.txt                  flask / paramiko / cryptography / truststore
├── README.md                         使用说明与上游对应关系
├── PROGRESS.md                       本文件
├── LICENSE                           MIT（沿用上游版权行）
├── src/
│   ├── core.js                293 行  表单 → config/run/submit/deploy + 校验清单
│   ├── flnc.js                271 行  上游流程：0-ccs / 1-seg / 2-QC / 3-demux / 4-refine 脚本 + 校验
│   ├── ui-*.js              1,445 行  页面逻辑（生成/上游/集群/环境与测试/结果/AI/设置）
│   ├── results.js              82 行  canvas 直方图 + 条形图
│   ├── i18n.js                 76 行  中英文切换（中文原文作 key）
│   ├── i18n/en.json           532 行  英文词典（含 {*} 模式）
│   ├── setup.js               110 行  安装脚本 + 自检脚本生成
│   ├── selftest.py            175 行  生成微型数据并真跑 5-express
│   ├── summarize_results.py   180 行  集群端只读汇总（纯标准库）
│   ├── plot_read_lengths.py   109 行  按 FASTA 记录统计读长（替代上游逐行版）
│   ├── build.py                73 行  src/ → static/index.html
│   ├── style.css              403 行  明/暗主题与组件
│   ├── *.html                 738 行  页面骨架与弹窗
│   └── tpl-*.txt            1,193 行  config/run/submit/deploy/env + 上游 5 步 + 安装模板
├── static/index.html         609 KB   构建产物（单文件，含全部模板与脚本）
└── tests/
    ├── gen_test.mjs           252 行  生成逻辑 + bash -n + configparser + 安装/自检脚本
    ├── test_backend.py        269 行  假 SSH 服务器 + Flask test client
    ├── mock_deepseek.py       100 行  兼容 mock，不花钱验证 AI 链路
    └── make_project.mjs        49 行  用一份 JSON 配置生成真实项目
```

合计约 **6,400 行**：后端 1,015、前端 JS 1,881、模板 1,611、集群端脚本 289、测试 572、HTML 627、样式 377、构建 44。

**生成的项目布局**（沿用你 `test2/` 的习惯）：

```
<工作目录>/<项目>/
├── 00.data/  01.script/{config.ini, easyae_env.sh, run_alleleexpress.sh, submit.sh,
│                        deploy_alleleexpress.sh, plot_read_lengths.py}
├── 02.work/express_out/{homoeologous_groups/, homoeologous_groups.ok, 5-express/, pipeline.log}
├── 03.result/01.express/{table/, figure/}
└── 04.log/
```

---

## 4. 验证记录

### 4.1 生成逻辑（`node tests/gen_test.mjs`）——全部通过

覆盖：占位符零残留、4 个 shell 脚本 `bash -n`、9 段 `config.ini` 的 configparser 解析、
关键键回读（`ref_gtf`/`threads`/`delimiter`/`flnc_fa_file`/`r_script_path`/`ref_transcript_quant`）、
空表单报错、`preCmd` 注入 `EASYAE_CONFIG_EOF` 被拦、SGE/local 作业头差异、QC 开关。

### 4.2 后端（`.venv/bin/python tests/test_backend.py`）——全部通过

本地起一个 paramiko 假 SSH 服务器 + Flask test client，覆盖：
token/Host 守卫（无 token、错 token 均 403）、连接 CRUD 且响应不含密文、
测试连接（指纹首次记录/二次不变、workdir、`run.py`、调度系统）、上传落盘、`bash` 执行与输出、
非法参数 `--evil` 被拒、工作路径之外上传/读文件被拒、非法文件名被拒、
结果摘要端点（基因行数/非零数/同源组过滤 `tmp` 目录/`ok_flag`）、
输入白名单（`..`、超范围线程、未知字段、非法分隔符）、日志脱敏（password/token/sk-/邮箱）、404。

### 4.3 端到端实跑

数据：拟南芥 7 倍体参考（`A.genes.gtf` 41 MB、`A.trans.fasta` 64 MB）+ 模拟 FLNC reads（628 MB、413,068 条）。
做法：复用 `test/data/homoeologous_groups`（3.1 GB，含 `homoeologous_groups.ok`）跳过 mmseqs+minimap2 预比对，
`scheduler=local` 跑 `bash 01.script/submit.sh --go`。

| 指标 | 结果 |
| --- | --- |
| 主流程耗时 | 36–64 秒（5 个同源组并行；`threads=10`） |
| `gene_counts.txt` | 36,697 行，与 `expected_output/5-express/` **md5 相同** |
| `transcript_counts.txt` | 40,852 行，md5 相同 |
| `trans2gene.txt` | 44,755 行，md5 相同 |
| `trans2trans.txt` | 40,852 行，md5 相同 |
| 归档 | `03.result/01.express/table/` 4 张表 + `md5.txt` + `line_counts.txt` |
| QC | `mapping_stats.txt`（413,068 条比对，唯一比对率 80.02%）、`saturation_curve.png`、`read_length_distribution.png` |

> 临时目录（3.1 GB 缓存副本）验证后已清理；复现方法见第 9 节。

### 4.4 服务冒烟

`python app.py --port 8799` → `/` 返回 200（119 KB，token 已注入、无 `__EASYAE_TOKEN__` 残留）、
`/api/health` 正常、无 token 请求 `/api/clusters` 返回 403。

### 4.5 真浏览器（2026-11-27，ZCode 内置浏览器）

在本地 `python app.py --port 8766` 上用真实浏览器逐页点过，控制台无报错：

| 页面 | 验证内容 |
| --- | --- |
| 首页 | 六个导航可用，模式标签显示“已连接程序” |
| 流程生成 | 填真实参数 → 检查清单 0 错误；7 个标签页都能切换；导出的 3 个脚本 `bash -n` 通过、无 `@@X@@` 残留、`config.ini` 9 段可解析 |
| 集群连接 | 添加/编辑弹窗、密码↔私钥切换、指纹显示；删除按钮二次确认 |
| 结果与 QC | 读取真实 `5-express` 目录：36,696 基因 / 36,384 非零 / TPM 中位数 22.555 / 40,851 转录本；两个 canvas 有 1 万+ 绘制像素；缩放随 ResizeObserver 重绘；切换主题后颜色跟着变 |
| AI 助手 | ①填表（差异表 + 批准后写回表单）、②环境检查、③诊断（读真实日志 + 建议 + 参数改动） |
| AI 设置 | 保存/清除 Key、Base URL、模型；测试连接 |

另外验证了“不启动后端、直接开 `static/index.html`”的只读模式：标签显示“只读预览”、提示条出现、
生成脚本仍然可用。

### 4.6 真实集群（`cluster` = <cluster-host>，主机名 login node）

本地程序 → 真实 SSH（ed25519 私钥）→ 真实 SLURM：

| 环节 | 结果 |
| --- | --- |
| 测试连接 | 登录 `user@login-node`；首次记录指纹 `SHA256:…`；识别 SLURM；列出 14 个分区；`scripts/run.py`、`gene_len.R`、`micromamba`、`Allele-Express` 环境全部找到 |
| 部署（UI 第 1 步） | 退出码 0；建 6 个目录；写 5 个脚本；环境检查 13 项全“正常”（python/Rscript/minimap2/samtools/bedtools/mmseqs、pandas·numpy·pysam、GenomicFeatures、三个参考文件）；GTF 前 5 个序列名都含分隔符 `g` |
| 提交（`sbatch`） | 探针作业 5932015 提交成功，在计算节点 c145 跑完并写出日志 |
| 目录浏览 / 看日志 | `/` 浏览、进入子目录、tail 文件都正常 |
| 结果摘要 | 见 4.5（服务器端只读脚本，不下载大表） |

> 这一轮暴露了“非登录 shell 的 PATH 里没有 sbatch/conda”的问题，已修（见第 5 节 #8）。

### 4.7 AI 链路（OpenAI 兼容 mock）

本机起一个 `/chat/completions` mock，把 Base URL 指过去（不需要真实 Key）：

| 验证点 | 结果 |
| --- | --- |
| `/api/ai/test` | 200，回复被回显 |
| `/api/agent/fill` | 白名单外的 `bogusField`、`threads_bad` 被丢弃；`preCmd` 也被丢弃（见 #12） |
| `/api/agent/diagnose` | 从项目目录找到最近日志；只发末尾片段；`fixes[].patch` 里只有 `threads`，`preCmd`/未知字段被丢弃 |
| 脱敏 | 日志里的 `password=hunter2secret`、`a@b.com`、`sk-…`、`token: …` 到模型侧都是 `***`，mock 收到的请求里没有原文 |
| 请求格式 | `Bearer` 头、`response_format: json_object`、form 字段一律字符串 |

### 4.8 真实数据、纯 UI 操作（2026-11-27）

数据：`demo/01.AT-Chr01`（A.genes.gtf 41 MB / A.trans.fasta 64 MB / A.cds 44 MB / A.genome 121 MB，
FLNC reads 628 MB、413,068 条，GTF 首列 `Chr1gA`–`Chr5gA`）。

按人操作的顺序点了一遍，只有"点按钮/填字段/看结果"，没有直接调接口：

| 步骤 | 操作 | 结果 |
| --- | --- | --- |
| 1 | 流程生成：清空 → 填 demo 路径 → 线程 10 / 内存 64 / SLURM / AMD_9654 | 检查清单 0 错误、3 条提示 |
| 2 | 部署到集群 → 第 1 步 | **先被自定义检查拦住**：`64G/10 核 = 6553M/核 > 队列每核上限 3600M`（这是新加的检查） |
| 3 | 按提示把内存改成 35 → 重新部署 | 退出码 0，13 项环境检查全绿，`内存配比 3584M/核 ≤ 3600M` |
| 4 | 提交作业（两次点击确认） | `Submitted batch job 5932525` |
| 5 | 查看作业状态 / 浏览 04.log / tail 日志 | 队列里看到 `RUNNING c109`；日志实时增长（mmseqs → minimap2 → 分组定量） |
| 6 | 等待 | `sacct`：**COMPLETED，00:05:50，MaxRSS 4.1 GB**（35G 限额够用） |
| 7 | 结果与 QC：读摘要 | 36,696 基因 / 36,384 非零 / TPM 中位数 22.555 / 40,851 转录本 / **5 个同源组**；Chr1–Chr5 的 counts 合计 103181 / 67385 / 80750 / 62404 / 90596 |
| 8 | 结果页看日志末尾 | 读到 `pipeline.log`，末尾是 `Pipeline completed successfully` |
| 9 | 部署面板第 4 步"读取摘要" | 与结果页一致（36696 行、40851 行、5 组） |
| 10 | AI 助手 ② 检查环境 | 安装目录、conda 环境、python 包、R 包、外部命令全部找到 |
| 11 | AI 助手 ③ 诊断（没有 Key） | 明确提示"还没有配置 DeepSeek，请先到 AI 设置保存 API Key" |

产出：`03.result/01.express/table/` 四张表 + `md5.txt` + `line_counts.txt`；
`figure/` 下 `mapping_stats.txt`、`saturation_curve.png`、`read_length_distribution.png`
（413,068 条 reads，中位读长 1,350 bp）。

与 `test/expected_output/5-express/` 对比：ID 集合全同、counts 总和都是 443,366、非零基因都是 36,384；
`trans2gene.txt` 逐字节一致，`trans2trans.txt` 只是行序不同；
`gene_counts.txt` 有 226/36,696（0.6%）、`transcript_counts.txt` 有 1,287/40,851（3.1%）数值不同。
原因是这次真跑了 mmseqs+minimap2，而参考结果来自预比对缓存——**不是工具的问题**。

---

### 4.9 FLNC 预处理（3-demultiplex / 4-refine，纯 UI）

数据：`demo/02.split_reads_to_flnc_reads`（split reads BAM 4.6 GB / 2,908,740 条，primer.fa 含 1 个 5' + 11 个 3' barcode）。

| 步骤 | 操作 | 结果 |
| --- | --- | --- |
| 1 | FLNC 预处理页：填项目/工作目录/样本 B2-Y-1/原始 BAM/引物/lima 2.12/cphasing-rs | 检查清单 0 错误 |
| 2 | 部署到集群 → 第 1 步 | 退出码 0；lima 2.12.0、isoseq 26.2.0、cphasing-rs、输入 BAM（4.3G）与 `.pbi` 全部找到 |
| 3 | 提交 3-demultiplex | `sbatch 5933077`，**2 分 39 秒 COMPLETED**，2,905,195 条 FL reads，只出现 1 个 barcode 对 `PCR_TSO_5p--bc1003_3p`（与原生产跑一致），自动软链成 `B2-Y-1.fl.bam` |
| 4 | 提交 4-refine | `sbatch 5933094`，**1 分 13 秒 COMPLETED**，2,560,571 条 FLNC reads；`cphasing-rs bam2fasta` 产出 4.9 GB FASTA |
| 5 | 与 9 月原生产结果对比 | `B2-Y-1.flnc.fasta` 大小 4,899,118,816 字节、2,560,571 条、**md5 `20c96fb9bcf2466252303e52a57dfafd` 完全相同** |

踩到并修掉的问题：

- **lima 2.9.0 读新版 Revio BAM 直接崩溃**（`std::length_error: cannot create std::vector larger than max_size()`，
  子集、原 BAM、各种参数组合都一样）。换 `~/software/bin/lima` 2.12.0 正常。脚本改为可指定 lima 路径，
  并在部署检查里打印版本、对 <2.11 给提醒
- **lima --isoseq 按 barcode 对写文件**（`<样本>.fl.<5p>--<3p>.bam`），不是直接写 `<样本>.fl.bam`；
  脚本现在扫描所有 barcode 对、选 reads 最多的一对软链成 `<样本>.fl.bam`
- 登录节点会 kill 掉 lima（输出被截断成 4 MB、缺 EOF），所有流程都必须走 sbatch/计算节点
- 部署检查里 `du -h` 对软链显示 0，改成 `du -hL`

---

### 4.10 上游 0–2 步（纯 UI，2026-11-27）

手上没有真实 subreads，也没有 pre-split 的 MAS concatemer BAM，所以用了**反向合成**（方案 1）：
从 `demo/02.split_reads_to_flnc_reads` 的真实 split reads 出发，用 pysam 合成
（a）200 条 concatemer（每 3 段拼接，用于第 1 步）和（b）90 条 subreads（3 passes，用于第 0 步）。

| 步骤 | 操作 | 结果 |
| --- | --- | --- |
| 1 | 上游页填表：subreads/引物/`pasa.final.cds`/segIn=concat.bam | 检查清单 0 错误 |
| 2 | 部署（7 个工具 + 3 个输入检查） | 退出码 0；ccs 6.4.0、skera 1.2.0、lima 2.12.0、isoseq、pbmm2、bedtools、cphasing-rs 全部找到 |
| 3 | 提交 1-read_segmentation | `sbatch 5933970`，**2 秒 COMPLETED**；200 条 concatemer → **414 段**，产出 segmented.bam(+pbi)、non_passing、summary.json 等 skera 标准文件 |
| 4 | 提交 2-split_QC | 先失败：`pbmm2 index ERROR: unsupported extension: pasa.final.cds`（见下）；修好后 `sbatch 5933980`，**11 秒 COMPLETED**；414 段 → 438 条比对记录、45 条通过 q20/primary、`bed_base_coverage.txt` 94,770 行、`cds_coverage_summary.txt` |
| 5 | 提交 0-ccs | `sbatch 5933975` **FAILED（预期）**：ccs 6.4.0 拒绝合成 subreads（见下） |

踩到并修掉 / 记录的问题：

- **pbmm2 只认 .fa/.fasta/.fna 扩展名**：注释文件常叫 `.cds`（`pasa.final.cds`），
  `pbmm2 index` 直接报 `unsupported extension`。2-split_QC 脚本现在先软链一份 `ref_cds.fasta` 再索引
- **ccs 6.4.0 是 2022 年的版本**：
  - 不认识 Revio 化学（`BINDINGKIT=103-496-900`），启动即 `map::at`
  - 用真实 Sequel II 化学（`101-894-200/101-826-100/5.0.0`，取自 `DATA/03.Pt/HiFi` 的 CCS BAM）能过化学检查，
    但随后报 `[pbbam] tag ERROR: cannot convert type boost::blank to unsigned char`
    （合成 BAM 的 np/ip/pw 标签不满足 pbbam 的内部要求）
  - 结论：**用合成 subreads 无法验证 0-ccs**；需要真实 subreads BAM（测序下机数据）或安装 SMRT Link 的 ccs
- 上游 `re_0_4` 里的 ccs 参数是 3.x 写法，脚本已映射到 6.x
  （`--noPolish→--skip-polish`、`--minPasses→--min-passes`、`--minSnr→--min-snr`、`--logFile→--log-file`、`--reportFile→--report-file`）
- 上游 2-split_QC 的两张 QC 图由编译进 `.so` 的 Python 生成，无法从字符串表还原；本工具产出它们依赖的
  `bed_base_coverage.txt` 和一份文字汇总

---

## 5. 本次迭代修掉的问题（都是实跑踩出来的）

### 5.1 v0.1.0（2026-11-26）

| # | 问题 | 修法 |
| --- | --- | --- |
| 1 | 模板里 `@@ENV_FILE@`、`@@RSCRIPT_PATH@` 少写一个 `@`，占位符没被替换，部署脚本里出现字面量 | 改成双 `@`；生成时断言无 `@@X@@` 残留 |
| 2 | `_easyae_find` 用 `[ -x ]` 判断，目录也算"可执行"，把 `~/.local/share/mamba` 当成了 `mamba` | 改为 `[ -f ] && [ -x ]` |
| 3 | 未设 `MAMBA_ROOT_PREFIX` 时 `micromamba env list` 的 Name 列为空，`awk '$1==e'` 永远匹配不到 | 按路径 `.../envs/<名字>` 匹配；并从 `.bashrc` 只读地补 `MAMBA_ROOT_PREFIX` |
| 4 | 结果页把 mmseqs 残留的 `tmp/`、`r_tmp/` 当成同源组 | 只认含 `<组名>_transcript_ids.txt` 的目录 |
| 5 | 归档时 `wc -l ./*.txt` 把 `md5.txt` 和自身也算进去 | 显式列出四张表 |
| 6 | `python ... \| tee` 块缓冲，日志长时间无输出 | 运行脚本导出 `PYTHONUNBUFFERED=1` |
| 7 | `plot_read_lengths.py` 模板缺失时会静默写空文件，`-f` 判断仍为真 | 生成端报错；运行脚本改 `-s`；`make_project` 同步写入 |

### 5.2 v0.1.1（2026-11-27，真浏览器/真集群/真 AI 链路暴露）

| # | 问题 | 影响 | 修法 |
| --- | --- | --- | --- |
| 8 | `app.py` 用 `html.replace("__EASYAE_TOKEN__", TOKEN)` 做了**全局**替换，把前端 `const PLACEHOLDER = '__EASYAE_TOKEN__'` 也改了 | **致命**：`detectBackend()` 里 `tok === PLACEHOLDER` 永远成立 → 页面永远“只读预览”，集群/AI/结果全部不可用 | 只替换 `content="__EASYAE_TOKEN__"`；占位符缺失时报 500 提示重新构建 |
| 9 | `loadTemplates()` 漏读 `tpl-readlen` | 检查清单永远有一条 err“缺少读长脚本”，直接挡住部署/提交按钮 | 补上；并让缺模板时降级为空串而不是让 boot 崩掉 |
| 10 | paramiko 5.x 的 `PKey.from_private_key` 只是 `cls(file_obj=…)` 的薄封装 | 私钥认证抛 `TypeError`，完全不可用 | 按 `Ed25519Key/ECDSAKey/RSAKey/DSSKey` 逐个尝试，口令错误给单独提示 |
| 11 | 远端命令走非登录 `bash -c`，PATH 里没有集群的 `sbatch`/`micromamba`（cluster 只在 `.bashrc` 里加 `/opt/gridview/slurm/bin`） | 测试连接报“没有调度系统”、提交报 `sbatch: command not found`、环境检查误报没装 micromamba | 给远端命令加一段 PATH 补丁（常见 slurm/pbs/sge/conda 目录 + `MAMBA_ROOT_PREFIX` 默认值）；`submit.sh` 里加 `_easyae_sched` 自己找 `sbatch/qsub`；AI 助手的环境检查脚本同样处理 |
| 12 | `/api/agent/fill` 用 `sanitize_patch(...)` 默认 `allow_text=True` | AI（或提示注入）能往 `preCmd` 里塞任意 shell，与“AI 只填表、不产生命令”的承诺不符 | 填表也改成 `allow_text=False`（与诊断一致），保留手动填写 |
| 13 | 页面用 `el.hidden=true` 控制显隐，但 `.check{display:flex}` 等规则覆盖了 `[hidden]` | 该隐藏的控件会露出来（如新增连接时的“重新记录指纹”、AI 提示条） | 加全局 `[hidden]{display:none!important}` |
| 14 | 主题切换后 canvas 不重绘 | 浅色主题下图表还是深色配色 | `applyTheme` 里调 `rsRedraw()`；ResizeObserver 复用同一函数 |
| 15 | `favicon.ico` 的 404 被全局异常处理器包成 500；`tail/head` 把 `tail: cannot open …` 原始报错当日志显示 | 日志噪音、误导 | 404 走 HTTPException 分支；`read_error()` 翻成“文件不存在/没有权限/这是个目录” |

---

## 6. 读上游源码得到的事实（已体现在工具设计与 README 中）

1. **只实现了 `ref_transcript_quant`（5-express）**：`MAS_workflow.py` 没有 `0-ccs`～`4-refine`、`6-AlleleFinder` 分支，
   `module_availability` 里那几个开关改了也不执行。
2. **多数 config 键不生效**：真正被读取的只有 `ref_gtf`、`ref_transcript`、`threads`、`delimiter`、`flnc_fa_file`、`r_script_path`；
   `ref_cds/ref_genome/sampling_proportions/mmseqs2_env_path` 只为保持官方格式而写；
   `[6-AlleleFinder]` 本版本没有实现，生成的 config 已不再包含该段。
   `mmseqs` 必须能从 `PATH` 调用。
3. **`High_quality_full_length_reads_plot.py` 有 bug**：逐行读 FASTA，把每个序列行当一条 read（`len(line)`/行尾数字）；
   行宽一致时内嵌小图 `binwidth=20` 使 numpy 抛 `ValueError: bins must be positive`（实跑已复现）。
   本工具改用自带的记录级 `plot_read_lengths.py`。
4. **`gene_counts.txt` 的 `TPM` 列实为 CPM**：`counts / sum(counts) * 1e6`，未做长度归一（上游原有算法，未改）。

---

## 7. 待办与下一步

### P0（建议下一步就做）

- [x] **真浏览器点一遍** —— 2026-11-27 完成，见 4.5；顺带修掉 8 个 bug（第 5.2 节）
- [x] **真实集群走一遍 SSH 链路** —— 2026-11-27 在 `cluster`(login node) 完成，见 4.6
- [ ] **真实 DeepSeek Key 实测** —— 请求格式/JSON/脱敏/白名单已用兼容 mock 验证（4.7），
      还差拿真 Key 跑一次看模型实际输出质量
- [ ] **在 UI 里提交一次完整作业** —— 部署与 `sbatch` 已各自验证，但还没从 UI 把整条流程跑完
      （需要在集群上真跑 mmseqs+minimap2，或先复制一份 `homoeologous_groups` 缓存进项目目录）

### P1

- [ ] 结果页增加“下载某张表”和“与另一目录对比 md5”（当前只能看统计量）。
- [ ] 饱和曲线 QC 的内存/时间：把 `trans_depth.txt`（10 bp 滑窗，可能几个 GB）先聚合再抽样，
      或允许只传 `--max-rows`。
- [ ] `local` 模式经 SSH 执行受后端 900 秒超时限制：改成"后台 + 轮询日志"的模式，或在 UI 上明确提示改用 slurm。
- [ ] 断点续跑的可视化：识别 `homoeologous_groups.ok` 后在页面上显示"将复用预比对缓存"。
- [ ] `clusters_ls` 的 `find -printf` 只有 GNU find 支持（macOS 上不可用），如果将来支持"本机当服务器"需要加分支。

### P2

- [x] 英文界面 —— 2026-11-27 完成：中文原文作 key，静态 HTML 走 DOM 遍历，动态块用 `tr()`；
      语言选择存 `localStorage`，切换后自动重载。
- [ ] Windows 的 `start.bat` 实机验证。
- [ ] 多模块支持：等上游补 `0-ccs`～`4-refine` 的驱动代码后再加对应表单与脚本（脚本模板已就绪）。
- [ ] 跨样本汇总（多样本表达矩阵 / 重复相关性图），目前是单样本定位。

---

## 8. 已知限制与风险

- **耦合点**：生成的脚本依赖上游三件事——`run.py --config -o` 的入口、`5-express/` 四张表的列格式、
  `homoeologous_groups.ok` 的跳过语义。上游一旦改这些，需要同步改 `tpl-run.txt` / `summarize_results.py`。
- **`local` 模式**：前台运行，受 900 s 后端超时限制；大样本请用 slurm/sge/pbs。
- **饱和曲线 QC**：把整个 `trans_depth.txt` 读进内存，大基因组注意内存（`EASYAE_QC=0` 可整体关闭 QC）。
- **凭据与指纹**：密码/私钥 Fernet 加密存 `~/.easyae/`（密钥同目录 600）；服务器重装后指纹变化会拒绝连接，
  需在编辑连接里勾选"重新记录服务器指纹"。
- **远端 PATH**：所有远端命令走非登录 `bash -c`（避免 `.bashrc` 的配额横幅混进输出），
  程序只会自动补 `/opt/gridview/slurm/bin`、`/opt/{slurm,pbs,sge,gridengine}`、`$HOME/{.local/share/mamba,micromamba,miniforge3,miniconda3,anaconda3}/bin` 等常见目录
  （`app.py` 的 `_EXTRA_PATH`）。如果你的 `sbatch`/`conda` 在别的地方，要么在“额外环境命令”里 `export PATH=...`，
  要么把目录加进 `_EXTRA_PATH`。生成的 `submit.sh` 也会自己找一遍 `sbatch`/`qsub`。
- **工作路径限制是字符串前缀比较**：`within()` 不解析符号链接，所以 workdir 里一个指向外部的软链接仍然会被读/写。
  单机自用没问题，但别把服务用 `--host 0.0.0.0` 暴露给别人。
- **共享登录节点**：不要用 `--host 0.0.0.0` 暴露给他人，否则别人能用你保存的集群账号。

---

## 9. 复现验证的方法

```bash
cd /public/home/user/software/easyAllele-Express

# 1) 生成逻辑
node tests/gen_test.mjs

# 2) 后端（假 SSH）
.venv/bin/python tests/test_backend.py

# 3) 端到端（复用预比对缓存，约 2–3 分钟含 QC）
node tests/make_project.mjs '{
 "project":"e2e_at7","workDir":"/tmp/ae-e2e",
 "alleleHome":"/public/home/user/software/Allele-Express",
 "envName":"Allele-Express",
 "refGtf":"/public/home/user/DATA/02.AT/1001Genomes/AlleleExpress_7_ploidy/gtf/clean/gname/A.genes.gtf",
 "refTranscript":"/public/home/user/DATA/02.AT/1001Genomes/AlleleExpress_7_ploidy/trans/A.trans.fasta",
 "flncFa":"/public/home/user/project/06.RNA-seq_quant/01.data_sim/test/A.simulated_ISO-seq_reads.fa",
 "sampleName":"A_sim","delimiter":"g","threads":"10","scheduler":"local"}'
cd /tmp/ae-e2e/e2e_at7
mkdir -p 02.work/express_out
cp -r /public/home/user/software/Allele-Express/test/data/homoeologous_groups 02.work/express_out/
cp /public/home/user/software/Allele-Express/test/data/homoeologous_groups.ok 02.work/express_out/
bash 01.script/deploy_alleleexpress.sh
bash 01.script/submit.sh --go

# 4) 核对（应与 expected_output 完全一致）
cd 03.result/01.express/table
for f in gene_counts.txt transcript_counts.txt trans2gene.txt trans2trans.txt; do
  cmp -s "$f" "/public/home/user/software/Allele-Express/test/expected_output/5-express/$f" \
    && echo "IDENTICAL $f" || echo "DIFF $f"
done
```

想看 AI 链路又不想花 Key 的钱，用自带的 mock：

```bash
.venv/bin/python tests/mock_deepseek.py 8899     # 另开一个终端
# 浏览器里 “AI 设置” → Base URL 填 http://127.0.0.1:8899，Key 随便填非空
# 跑完看 tests/mock_requests.log：能核对请求格式，以及日志里的密码/邮箱/sk- 是否都被打成 ***
```

---

## 10. 变更记录

**2026-11-27 · v0.2.0（改名 easyFastAE + 环境安装/自检 + 中英文）**

- 产品名改为 **easyFastAE**（侧栏、页脚、启动提示、文档同步）
- 新增「环境与测试」页：
  - **一键安装运行环境**：生成 `install.sh`，自动找 micromamba/mamba/conda、读取 `MAMBA_ROOT_PREFIX`、
    环境已存在则跳过创建；装 python/R/生信工具后逐项验证，日志实时回传
  - **生成测试数据并自检**：生成 2 个同源组、12 个基因、300 条模拟 FLNC reads，写 config.ini 并真跑
    `run.py`，检查 5-express 四张表是否产出；不依赖任何外部数据
- 新增中英文切换（侧栏底部），选择存 `localStorage`；英文模式下逐页扫过，除语言按钮和生成脚本外无残留中文
- 英文术语校对：`集群连接 → Cluster connections`、`流程生成 → Pipeline generation`、`环境与测试 → Environment & test`；
  统一 conda environment name / Working directory / installation directory / homoeologous groups /
  per-record 等术语，修正若干语法与残留片段；503 条词条无中文残留、占位符计数一致
- AI 助手真机验证：真实 DeepSeek 填表（只改样本名/时限两项）→ 应用 → 环境检查通过 →
  一键流程完成部署、提交（作业 5935987）、监控和摘要（36,696 基因 / 5 同源组）
- 修：诊断日志原来在最近 8 个文件里优先挑带 error 的，旧失败作业会压过刚成功的新作业；
  改为以最新 `slurm-<job>.out/.err` 为锚，只带同一时段的 pipeline 日志，并加回归测试
- 修：`/api/ai/test` 原来只给 20 token，`deepseek-flash` 先输出推理内容导致 `content` 为空、被误判成不可用；
  改为 256 token，且 HTTP 200 即视为连通（无文本时提示“连接成功但模型没有返回文本”）
- 修：API Key 混入中文/空格时，HTTP 头无法用 latin-1 编码，接口直接 500 `UnicodeEncodeError`；
  保存和调用前都校验可见 ASCII，返回可读提示；“删除已保存的 Key”不再重置 Base URL/模型/CA
- 结果与 QC 的输出文件表新增逐文件下载：通过 SFTP 按需取回，限制在连接工作路径内、文件名白名单、64 MB 上限
- README 重写为中英双语（README.md + README.zh-CN.md），按 easyKMERIA 的组织方式；明确说明使用的是
  经过修改和加速的 Allele-Express；全仓库移除 `Allele-Express_mod` 名称
- `start.sh --break`：按端口停止本地服务（默认 8766，可用 `EASYAE_PORT` 指定）；只结束 `app.py`
  进程，端口被其它程序占用时默认拒绝，`EASYAE_FORCE=1` 可强制
- 英文模式补齐动态文案：结果页 KPI/表头/下载提示、AI 助手的步骤标题/按钮/字段名/监控日志；
  DeepSeek 的 notes/summary/cause/fixes 通过 `lang` 参数按界面语言生成；
  共享的复制提示、请求错误、调度不一致警告、列表分隔符也全部英文化
- 首页新增核心算法示意图与四段说明（Reads Clustering / CSP Finder）；删掉原来的同源组 ribbon 示意图
- 首页流程图改为两行：预处理（ccs → segmentation → split QC → demultiplex → refine）+ 主流程
  （prepare → cluster → quant → merge → plot）；plot 与其它节点同色，两行下方的补充说明去掉
- 首页精简：去掉右侧 run.py 命令卡；hero 文案改为“从 raw reads 做出 FLNC reads”；
  “七个页面”补上「环境与测试」并改为八个
- 去掉 AlleleFinder：生成的 config.ini 不再写 `[6-AlleleFinder]` 和 `AlleleFinder = false`，
  首页不再链接 AlleleFinder；用带缓存的真实项目回归验证，`run.py` 正常跑完并产出四张表
- 去掉界面与文档里对第三方项目的参照表述，只保留上游 Allele-Express 的链接与介绍
- 测试：`gen_test.mjs` 新增安装/自检脚本生成与 `bash -n`、8 段 config 断言；
  `test_backend.py` 新增 `tpl-install` / `tpl-selftest-py` 与 `#setup` 页面断言；两套全过

**2026-11-27 · v0.1.6（首页流程图两行 + 侧栏精简）**

- 首页流程图改成两行：
  - 第一行「上游 · 可选」：ccs → segmentation → split QC → demultiplex → refine（金色，对应 config 的 0-ccs～4-refine）
  - 第二行「主流程」：prepare → cluster → quant → merge → plot（青色；plot 即原来的 QC，金色标为本工具附加）
  - 第二行前四步按 `MAS_workflow.py` 的实际分工描述（建索引/比对/覆盖度 → 按 delimiter 分组拆 SAM → 各组并行定量 → 合并出四张表）
- 侧栏「工作流」去掉 FLNC 入口（`#flnc` 仍可用，从首页流程图进入；路由和页面都保留）
- 按你的决定，0-ccs 记为「已实现、未实测」：脚本/参数映射/UI 都就绪，等真实 subreads BAM

**2026-11-27 · v0.1.5（上游 0–2 步）**

- 「FLNC 预处理」扩成「上游流程（raw → FLNC）」，按原始 config 加了三步：
  `0-ccs`（ccs）、`1-read_segmentation`（skera split）、`2-split_QC`（pbmm2 + samtools + bedtools）
- 五步各自独立的单样本脚本，模块目录按上游布局：`02.work/flnc/{0-ccs,1-read_segmentation,2-split_QC,3-demultiplex,4-refine}`
- 输入自动串联（0→1→2/3→4），每一步都可以用表单里的覆盖字段指向已有 BAM，跳过前面的步骤
- ccs 参数按 `re_0_4` 的配置键保留（minPasses/minLength/minSnr/maxLength/minrq/user_parameters），
  生成时映射到 ccs 6.x 的参数名
- 部署检查覆盖 7 个工具（ccs/skera/lima/isoseq/pbmm2/samtools/bedtools + bam2fasta）和 5 个输入
- 修：pbmm2 遇到 `.cds` 扩展名会 `unsupported extension`，先软链 `ref_cds.fasta`
- 验证：1-read_segmentation（200 concatemer → 414 段）和 2-split_QC（414 段 → 94,770 行覆盖度）
  已通过 UI 真跑；0-ccs 脚本可运行但合成 subreads 过不了 ccs 6.4.0 的标签校验，见 4.10

**2026-11-27 · v0.1.4（FLNC 预处理：3-demultiplex + 4-refine）**

- 新增「FLNC 预处理」页：把原来的多样本 `run_FLNC_reads.sh` 拆成**两个单样本脚本** ——
  `run_demultiplex.sh`（lima 去引物拆 barcode）和 `run_refine.sh`（isoseq refine 去 polyA + bam2fasta）
- 每页一套完整流程：填表 → 检查清单 → 部署脚本 → 提交两个步骤 → 看状态 → 浏览日志；
  产物 FASTA 的路径直接显示在页面上，复制到 5-express 即可
- 生成的脚本：shebang 第一行、调度器头、环境激活、输入/工具检查、日志、失败码都分开；
  bam2fasta 优先 cphasing-rs，其次 pbtk、最后 samtools fasta
- 部署检查新增：lima 版本（<2.11 提醒）、`.pbi` 索引、bam2fasta 来源、输入文件大小（跟软链用 `du -hL`）
- 修复测试中发现的 `FLNC_IDS → 配置键` 映射错误（表单值没进生成器）和 `@@LIMA_PATH@@` 未替换
- 验证：见 4.9，最终 FASTA 与 9 月生产结果 **md5 完全相同**

**2026-11-27 · v0.1.3（真实数据全流程）**

- 用 `demo/01.AT-Chr01`（7 倍体拟南芥，413,068 条 FLNC reads）从 UI 走完
  填表 → 部署 → `sbatch` 提交 → 5 分 50 秒跑完 → 结果页/摘要/日志，见 4.8
- 修复：构建时模板紧跟 `<script>` 标签那一段注入了一个换行，导致生成的 `run_alleleexpress.sh`
  第一行是空行；`bash -n` 不报错，但 `sbatch` 会拒绝（"first line must start with #!"）。
  之前只用 `scheduler=local` 跑过端到端，所以一直没暴露
  —— 修在 `build.py`（模板紧贴标签）与 `aeBuildRun`（兜底去掉前导空行），并在两套测试里加了断言
- 新增：部署脚本在提交前用 `scontrol show partition` 读分区的 `MaxMemPerCPU`/`DefMemPerCPU`，
  校验 `内存 ÷ 线程数`；超了直接报"把内存改成 ≤35G，或把线程数改成 ≥19"这样的可执行建议。
  本集群 AMD_9654 每核上限 3600M，表单默认 64G/10 核 = 6553M/核 本来必然被拒
- 验证：四张表 ID 集合与 counts 总和（443,366）与 `expected_output` 一致；
  数值有 0.6% 基因 / 3.1% 转录本不同——这次是重新跑 mmseqs+minimap2，而参考结果用的是预比对缓存

**2026-11-27 · v0.1.2（界面重构）**

- 布局与视觉重做：深色侧栏（品牌标记、核苷酸色条、分组导航 + 图标、主题按钮、
  Star 链接）、IBM Plex Sans/Mono 字体、青碧色强调色、常深色代码块、方形卡片、页头渐变下划线
- 首页重做：hero + 命令卡 + 5 步时间线（最后一步 QC 标金色表示本工具附加）、静态提示、
  「关于 Allele-Express」链接卡（GitHub / config 说明 / 输出说明 / AlleleFinder）与「支持开源」卡、
  六个页面入口、跑之前的 5 条确认
- 流程生成改成「卡片 + 编号步骤带」：检查清单常驻输出卡顶部，标签页只切换脚本；
  长路径字段跨整行，避免在 200px 网格里看不全
- 集群连接/结果/AI 页面统一到同一套卡片、弹窗（dialog + 遮罩）、表格与日志样式
- 修复：弹窗被页脚文字覆盖（`.main-col` 的 z-index 让后出现的 footer 压过 main 的 stacking context）；
  改为 `isolation:isolate` + 水印 `z-index:-1`
- 首页第 6 张卡可直接跳到「流程生成 → 部署到集群」标签（`data-tab-jump`）
- 配色与 KMERIA 区分开：保留它的布局与组件语汇，但换成青碧（teal）配色 ——
  深墨绿侧栏 `#10231F` + 青绿强调 `#0F766E`（暗色 `#4FD1C5`），次强调色琥珀 `#B45309`/`#F0A868`
- 顺手修掉两个隐藏问题：样式里缺 `--accent2` 导致结果页条形图一直用硬编码橙色兜底；
  缺 `--text` 导致图表坐标轴文字在暗色主题下用深色（几乎看不见），改为读 `--fg`
- 验证：六个页面 + 弹窗 + 明暗两套主题逐页截图核对；后端测试全过（`[hidden]` 断言改成正则匹配）

**2026-11-27 · v0.1.1（真机测试版）**

- 验证：真浏览器六页全过；真实集群（cluster/login node）SSH + 部署 + `sbatch` + 摘要；AI 链路用兼容 mock 跑通
- 修复（详见 5.2）：
  - 令牌全局替换导致前端永远“只读预览”（致命）
  - `loadTemplates` 漏读 `tpl-readlen`，检查清单永久报错并挡住部署
  - paramiko 5.x 私钥解析抛 `TypeError`
  - 非登录 shell 没有 `sbatch`/`micromamba`（检测、提交、环境检查三处）
  - AI 填表可写 `preCmd`（与安全模型冲突）
  - `[hidden]` 被 `display` 规则覆盖、主题切换不重绘 canvas、404 变 500、tail 原始报错
- 测试：`tests/test_backend.py` 新增 8 组回归（页面令牌/占位符共存、模板齐全、隐藏样式、私钥解析、AI 不能改 preCmd）

**2026-11-26 · v0.1.0（首个可用版本）**

- 新增：后端、六个页面、五个模板、集群端两个脚本、三套测试
- 修复：单 `@` 占位符、环境发现（目录误判、micromamba 空 Name 列）、同源组过滤、归档表格清单、
  日志缓冲、读长脚本缺失保护（详见第 5.1 节）
- 验证：生成测试全过、后端测试全过、端到端四张表与 `expected_output` 逐字节一致
- 环境事实：conda 环境 `Allele-Express`（Python 3.10.13、pandas 2.3.3、pysam 0.24.0、R 4.4.3 + GenomicFeatures 1.58.0），
  SLURM 经 `/opt/gridview/slurm/bin`
