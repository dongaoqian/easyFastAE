# easyFastAE

**加速版 [Allele-Express](https://github.com/xiaochen-eden/Allele-Express) 的无代码图形助手** —— 面向多倍体的等位基因特异表达定量。

[English](README.md) | 简体中文

<p align="center"><img src="src/assets/algorithm.jpg" alt="easyFastAE 核心算法" width="760"></p>

easyFastAE 是一个运行在本机的小型网页应用。填好参考数据、FLNC reads 和集群参数，它会生成完整的
`config.ini`，以及部署、运行、提交和环境脚本，交给经过修改和加速的 Allele-Express 执行。之后它可以通过
SSH 登录你的 Linux 集群，部署、提交作业、跟踪日志，并把四张表达表和 QC 图读回来。可选的 DeepSeek 助手
能用一句话填表、检查环境、诊断失败，并按步骤征求批准后跑完整条流程。

这里使用的 Allele-Express **不是上游原版**：我们修改并优化了它的代码，提升了运行速度与稳定性。本仓库
只包含图形界面；加速版后端安装在服务器上，由 `alleleHome` 字段指向。除了这个后端和它的 conda 环境，
集群上不需要安装任何东西。

## 快速开始

本机需要 Python 3.9 或更高版本。

```bash
cd easyFastAE
./start.sh            # Windows 用 start.bat
```

第一次运行会自动创建虚拟环境、安装依赖，并打开 <http://127.0.0.1:8766>。
手动启动：`pip install -r requirements.txt && python app.py --open`。

不启动后端也可以直接打开 `static/index.html`：脚本生成、检查清单和结果图预览可用；
SSH、提交作业、结果下载和 DeepSeek 不可用。

## 功能

| 页面 | 作用 |
| --- | --- |
| **首页** | 工具定位、两行流程图和核心算法说明。 |
| **流程生成** | 参考数据、样本和集群参数 → `config.ini`、部署/运行/提交/环境脚本，以及实时检查清单。 |
| **上游流程** | 可选的原始数据步骤：0-ccs（ccs）、1-read_segmentation（skera）、2-split_QC（pbmm2 + bedtools）、3-demultiplex（lima）、4-refine（isoseq refine + bam2fasta）。每一步都是独立的单样本脚本。 |
| **集群连接** | 保存 SSH 登录（密码或私钥），探测 SLURM/SGE/PBS 与队列，检查 `scripts/run.py`、conda 环境和工作目录；首次连接记录主机指纹（TOFU）。 |
| **环境与测试** | 在服务器上生成并执行 conda 安装脚本；再生成一份微型数据真跑 5-express，确认环境确实可用。 |
| **结果与 QC** | 在服务器上运行只读汇总脚本，画基因/转录本统计和 QC 图，并**逐个下载输出表**。 |
| **AI 助手** | DeepSeek 填表、检查环境、诊断最近一次运行，或在每步批准后跑完整条流程。 |
| **AI 设置** | 保存 DeepSeek Key、Base URL、模型和可选的 CA 证书。 |

## 流程

```
raw reads ──ccs──▶ HiFi ──skera──▶ split reads ──lima──▶ FL reads ──isoseq refine──▶ FLNC reads
                                  └── pbmm2 + bedtools ──▶ 拆分质控（覆盖度）

FLNC reads ──prepare──▶ cluster ──▶ quant ──▶ merge ──▶ TPM + 四张表
                │           │          │         │
            建索引/比对   按 delimiter  各组并行   合并各组、
            10 bp 覆盖度   分同源组      归属与计数  TPM、trans2trans
```

上游步骤是可选的：把后续步骤的输入指向已有的 BAM，就可以跳过前面的步骤。最终得到的
`<项目>/02.work/flnc/4-refine/<样本>.flnc.fasta` 直接填到「流程生成 → FLNC reads FASTA」。

## 核心算法

- **Reads 预处理** —— ccs 把 subreads 做成 HiFi；skera 拆开 MAS 连接；pbmm2 比对参考 CDS 评估覆盖度；
  lima 去引物、拆 barcode；isoseq refine 去 polyA。
- **Reads Clustering** —— MMseqs2 easy-linclust 在 90% 序列一致性、80% 查询覆盖度下聚类；簇代表 read
  先确定目标转录本，同簇其它 read 优先落到同一个转录本。
- **CSP Finder** —— 把转录本切成 10 bp 无重叠窗口；连续 5 个窗口滑动，标准差首次低于 1.0 的窗口末端
  记为覆盖度稳定点（CSP）；优先采用低噪声区域的 read。
- **定量** —— minimap2 比对结果按 MAPQ、编辑距离、as/de 标签依次择优。基因表达量按
  `counts / 总 counts × 1e6` 计算。全长 reads 已经对应完整转录本，因此不做长度校正——
  `gene_counts.txt` 里的 `TPM` 列实际上是 CPM。

## 结果与下载

「结果与 QC」页默认只从服务器读取统计量。输出文件表会列出 `5-express/` 下的每个文件，每行带一个
**下载** 按钮；点一下才通过 SFTP 取回并保存到本地。下载被限制在连接的工作目录内，文件名走白名单，
超过 64 MB 的文件会被拒绝（请在服务器上处理）。

## AI 助手

DeepSeek 可以：

- 把一句话转成表单字段（只改白名单字段，永远不会改 `preCmd`）；
- 检查安装目录、conda 环境、Python/R 包和外部命令；
- 读取最近一次作业的日志并给出修正建议；
- 跑完整条流程：环境检查 → 部署（需批准）→ 提交（需批准）→ 监控 → 诊断并重试（需批准，最多 2 次）
  → 结果摘要。

API Key 加密保存在本机；诊断只发送最近一次运行日志的末尾，密码、Key 和邮箱会先打码。
`deepseek-chat` 和 `deepseek-flash` 都可以使用。

## 安全

- 只监听 `127.0.0.1`。每次启动生成随机令牌，所有 API 调用都要携带；同时校验 Host 和 Origin，
  其它网页无法访问本机服务。
- 密码、私钥和 API Key 用 Fernet 加密存放在 `~/.easyae/`（可用 `EASYAE_HOME` 改变位置）。
- 首次 SSH 连接记录主机指纹，之后指纹变化会拒绝连接。
- 没有任意命令执行：后端只在连接的工作目录内上传并运行生成的脚本、用 `sbatch`/`qsub` 提交、
  列作业、读日志、下载结果文件，参数传递走白名单。
- DeepSeek 不会收到基因组或表达数据，只会收到你的描述、表单值和打码后的日志末尾。

## 已知限制

- 一个项目一个样本。Allele-Express 本身就是单样本定量；多样本请分别生成、分别运行。
- 上游 `MAS_workflow` 只实现了 `ref_transcript_quant`（5-express）。`module_availability` 里的其它开关
  不会生效；raw→FLNC 的步骤是本工具单独生成的脚本。
- **0-ccs 已实现，但还没有用真实 subreads 验证**：ccs 6.4 不接受测试用的合成 BAM（Revio 和
  Sequel II 化学都报错）。请用真实 subreads 和较新的 SBS/ccs。
- `TPM` 列实际是 CPM（`counts / sum(counts) × 1e6`），与上游一致。
- `local` 模式在前台运行，受后端超时限制；真实样本请用 SLURM/SGE/PBS。
- 提供了 Windows 的 `start.bat`，但还没有在真实 Windows 机器上验证。

## 开发

```
app.py                  Flask + paramiko 后端
src/                    页面源码、模板、i18n、安装/自检脚本、算法图
static/index.html       单文件构建产物（用 python src/build.py 重新生成）
tests/                  gen_test.mjs、test_backend.py、mock_deepseek.py
```

```bash
node tests/gen_test.mjs            # 脚本生成、configparser、bash -n
.venv/bin/python tests/test_backend.py
```

## 上游、修改与许可

easyFastAE 基于 [Allele-Express](https://github.com/xiaochen-eden/Allele-Express)（MIT）。我们维护了一份
经过修改和加速的 Allele-Express：easyFastAE 使用的流程做了性能优化并包含稳定性修复，因此与上游发行版
并非逐字节一致。本仓库中的图形界面是独立代码，按 MIT 许可发布；我们对 Allele-Express 的修改也按同样的
MIT 条款分发。上游部分的版权与许可声明仍然适用。

如果在论文中使用 Allele-Express，请按上游项目的要求引用；easyFastAE 是配套工具。
