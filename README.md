# easyFastAE

**A no-code graphical assistant for an accelerated build of [Allele-Express](https://github.com/xiaochen-eden/Allele-Express)** — allele-specific expression quantification for polyploids.

English | [简体中文](README.zh-CN.md)

<p align="center"><img src="src/assets/algorithm.jpg" alt="easyFastAE core algorithm" width="760"></p>

easyFastAE is a small local web app. Fill in reference data, FLNC reads and cluster settings; it writes a complete
`config.ini` plus deploy, run, submit and environment scripts for a modified, accelerated Allele-Express build.
It can then log in to your Linux cluster over SSH, deploy and submit the job, follow the logs, and read back the
four expression tables and QC figures. An optional DeepSeek assistant fills forms from one sentence, checks the
environment, diagnoses failures, and can run the whole flow with an approval click at every step that changes the server.

The Allele-Express build used here is **not the stock upstream release**: we modified and optimized it for speed
and stability. This repository contains the GUI; the accelerated backend is installed on the machine or cluster
and referenced by the `alleleHome` field. Nothing has to be installed on the cluster except that backend and its
conda environment.

## Quick start

Requires Python 3.9 or newer on your own computer.

```bash
cd easyFastAE
./start.sh            # Windows: start.bat
```

The first run creates a virtual environment, installs the dependencies, and opens <http://127.0.0.1:8766>.
Manual start: `pip install -r requirements.txt && python app.py --open`.

You can also open `static/index.html` without the backend: script generation, checklists and figure previews work,
but SSH, job submission, result download and DeepSeek do not.

## What it does

| Page | What it does |
| --- | --- |
| **Home** | What the tool does, the two-row workflow and the core algorithm. |
| **Pipeline generation** | Reference data, sample and cluster settings → `config.ini`, deploy/run/submit/environment scripts, plus a live checklist. |
| **Upstream pipeline** | Optional raw-read steps: 0-ccs (ccs), 1-read_segmentation (skera), 2-split_QC (pbmm2 + bedtools), 3-demultiplex (lima), 4-refine (isoseq refine + bam2fasta). Each is an independent single-sample script. |
| **Cluster connections** | Save SSH logins (password or private key), detect SLURM/SGE/PBS and queues, test `scripts/run.py`, the conda environment and the working directory; pin the host fingerprint (TOFU). |
| **Environment & test** | Generate and run a conda installer on the server, then generate a miniature dataset and actually run 5-express to prove the environment works. |
| **Results & QC** | Run a read-only summary script on the server, chart gene/transcript statistics and QC, and **download each output table separately**. |
| **AI assistant** | DeepSeek fills the form, checks the environment, diagnoses the latest run, or runs the whole pipeline with per-step approvals. |
| **AI settings** | Store the DeepSeek key, base URL, model and optional CA bundle. |

## Workflow

```
raw reads ──ccs──▶ HiFi ──skera──▶ split reads ──lima──▶ FL reads ──isoseq refine──▶ FLNC reads
                                  └── pbmm2 + bedtools ──▶ split QC (coverage)

FLNC reads ──prepare──▶ cluster ──▶ quant ──▶ merge ──▶ TPM + 4 tables
                │           │          │         │
          index/align   split by     per-group   merge groups,
          10 bp depth   delimiter    assignment  TPM, trans2trans
```

The upstream steps are optional and can be skipped by pointing a later step at an existing BAM. The final
`<project>/02.work/flnc/4-refine/<sample>.flnc.fasta` goes straight into **Pipeline generation → FLNC reads FASTA**.

## Core algorithm

- **Reads preprocessing** — ccs builds HiFi consensus, skera splits MAS concatemers, pbmm2 checks coverage against
  the reference CDS, lima removes primers and splits barcodes, isoseq refine drops polyA.
- **Reads Clustering** — MMseqs2 easy-linclust groups reads at 90% identity and 80% query coverage; the cluster
  representative picks its target transcript first, and the rest of the cluster prefers the same one.
- **CSP Finder** — each transcript is cut into non-overlapping 10 bp windows. Over a sliding window of five windows,
  the end of the first window whose standard deviation is below 1.0 is the coverage stable point (CSP). Reads in
  low-noise regions are preferred.
- **Quantification** — minimap2 hits are ranked by MAPQ, edit distance and as/de tags. Gene expression is
  `counts / total counts × 1e6`. Full-length reads already represent complete transcripts, so no length correction
  is applied — the `TPM` column in `gene_counts.txt` is therefore really CPM.

## Results and downloads

The **Results & QC** page reads only summary statistics from the server by default. The output-file table lists
every file under `5-express/` with a **Download** button; each table is fetched over SFTP on demand and saved locally.
Downloads are confined to the connection's working directory, filenames are whitelisted, and files over 64 MB are
refused in the browser (process those on the server).

## AI assistant

DeepSeek can:

- turn one sentence into form fields (only whitelisted fields; `preCmd` is never changed),
- check the installed directory, conda environment, Python/R packages and external commands,
- read the latest job's logs and propose fixes,
- run the whole flow: environment check → deploy (approval) → submit (approval) → monitor → diagnose and retry
  (approval, at most twice) → result summary.

The API key is encrypted locally; diagnosis sends only the tail of the latest run's logs with passwords, keys and
emails masked. `deepseek-chat` and `deepseek-flash` both work.

## Security

- Listens on `127.0.0.1` only. A random token is generated at each start; every API call must carry it, and Host and
  Origin are checked so other web pages cannot talk to the local app.
- Passwords, private keys and the API key are Fernet-encrypted under `~/.easyae/` (change it with `EASYAE_HOME`).
- The first SSH connection records the host fingerprint; a changed fingerprint is refused.
- There is no arbitrary command execution: the backend uploads and runs generated scripts in the connection's working
  path, submits with `sbatch`/`qsub`, lists jobs, tails logs and downloads result files. Argument passing is whitelisted.
- DeepSeek never receives genome or expression data; only your sentence, form values and masked log tails.

## Known limitations

- One sample per project. Allele-Express itself is single-sample; generate and run each sample separately.
- The upstream `MAS_workflow` implements `ref_transcript_quant` (5-express) only. The other `module_availability`
  switches do nothing; the raw→FLNC steps are separate scripts generated by this GUI.
- **0-ccs is implemented but not yet validated on real subreads**: ccs 6.4 rejects the synthetic BAMs used for testing
  (Revio and Sequel II chemistries both fail). Use real subreads and a current SBS/ccs build.
- The `TPM` column is CPM (`counts / sum(counts) × 1e6`), as in upstream.
- `local` mode runs in the foreground and is bounded by the backend timeout; use SLURM/SGE/PBS for real samples.
- Windows `start.bat` is provided but has not been tested on a real Windows machine.

## Development

```
app.py                  Flask + paramiko backend
src/                    page sources, templates, i18n, installer/self-test scripts, algorithm figure
static/index.html       single-file build (python src/build.py regenerates it)
tests/                  gen_test.mjs, test_backend.py, mock_deepseek.py
```

```bash
node tests/gen_test.mjs            # script generation, configparser, bash -n
.venv/bin/python tests/test_backend.py
```

## Upstream, modifications and license

easyFastAE is built on [Allele-Express](https://github.com/xiaochen-eden/Allele-Express) (MIT). We maintain a
modified, accelerated build of Allele-Express: the pipeline used by easyFastAE is optimized for speed and includes
stability fixes, so it is not byte-identical to the upstream release. The GUI in this repository is independent
code and is released under the MIT license; our modifications to Allele-Express are distributed under the same
MIT terms. Upstream copyright and license notices still apply to the upstream parts.

If you use Allele-Express in a paper, cite it as the upstream project asks; easyFastAE is a companion tool.
