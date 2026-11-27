/* ===== 配置生成与校验 =====
   全部在前端完成: 后端不懂 Allele-Express, 只负责把生成好的脚本传上去执行。
   输入: 表单 cfg + 四个模板 (config/run/submit/deploy, 环境脚本由 deploy 内嵌)
   输出: {checks, config, run, submit, deploy, paths}
*/
const str = s => String(s == null ? '' : s);

const AE_DEFAULTS = {
  project: '', workDir: '', alleleHome: '', envName: 'Allele-Express', preCmd: '',
  refGtf: '', refTranscript: '', refCds: '', refGenome: '',
  flncFa: '', sampleName: '', delimiter: 'g',
  threads: '10', sampling: '0.05 0.1 0.2 0.4 0.6 0.8 1.0', mmseqs: '', rScriptPath: '',
  scheduler: 'slurm', queue: '', memory: '64', time: '72:00:00', qc: true
};

const AE_EXAMPLE = Object.assign({}, AE_DEFAULTS, {
  project: 'at_ase_demo',
  workDir: '/public/home/yourname/ase_runs',
  alleleHome: '/public/home/yourname/software/Allele-Express_mod',
  refGtf: '/public/home/yourname/DATA/ref/A.genes.gtf',
  refTranscript: '/public/home/yourname/DATA/ref/A.trans.fasta',
  refCds: '/public/home/yourname/DATA/ref/A.cds.fasta',
  refGenome: '/public/home/yourname/DATA/ref/A.genome.fasta',
  flncFa: '/public/home/yourname/data/A.simulated_ISO-seq_reads.fa',
  sampleName: 'A_sim',
  delimiter: 'g', threads: '10', queue: 'AMD_9654', memory: '64',
  mmseqs: '/public/home/yourname/.local/share/mamba/envs/Allele-Express/bin/mmseqs',
  rScriptPath: ''
});

const AE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/;
const AE_PATH_RE = /^\/[A-Za-z0-9_./@+=-]{0,300}$/;
const AE_DELIM_RE = /^[A-Za-z0-9_.-]{1,3}$/;
const AE_TIME_RE = /^(\d{1,4}-)?\d{1,4}:\d{2}:\d{2}$/;
const AE_STEP_DIR = {
  groups: 'homoeologous_groups',
  express: '5-express'
};
const AE_SCHED_NAME = { slurm: 'SLURM', sge: 'SGE', pbs: 'PBS', local: '直接运行' };

function aeJoin(a, b) { return String(a || '').replace(/\/+$/, '') + '/' + String(b || '').replace(/^\/+/, ''); }
function aeNormPath(p) { return String(p || '').trim().replace(/\/+$/, ''); }
function aeIsNum(s) { return s !== '' && s != null && !isNaN(Number(s)); }

function aePaths(cfg) {
  const workDir = aeNormPath(cfg.workDir);
  const home = aeNormPath(cfg.alleleHome);
  const projectDir = aeJoin(workDir || '/path/to/workdir', cfg.project || 'allele_express_project');
  const scriptDir = aeJoin(projectDir, '01.script');
  return {
    home,
    projectDir,
    scriptDir,
    outDir: aeJoin(projectDir, '02.work/express_out'),
    logDir: aeJoin(projectDir, '04.log'),
    resultDir: aeJoin(projectDir, '03.result/01.express'),
    configFile: aeJoin(scriptDir, 'config.ini'),
    envFile: aeJoin(scriptDir, 'easyae_env.sh'),
    runScript: 'run_alleleexpress.sh',
    submitScript: 'submit.sh',
    rScriptPath: aeNormPath(cfg.rScriptPath) || aeJoin(home || '/path/to/Allele-Express_mod', 'scripts')
  };
}

function aeSchedHeader(cfg, paths) {
  const threads = String(cfg.threads).trim() || '10';
  const mem = String(cfg.memory).trim() || '64';
  const time = String(cfg.time).trim() || '72:00:00';
  const job = ('ae_' + (cfg.sampleName || cfg.project || 'run')).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 60);
  const L = [];
  if (cfg.scheduler === 'slurm') {
    L.push('#SBATCH -J ' + job, '#SBATCH -N 1', '#SBATCH --ntasks-per-node=' + threads);
    if (cfg.queue) L.push('#SBATCH -p ' + cfg.queue);
    L.push('#SBATCH --mem=' + mem + 'G', '#SBATCH --time=' + time,
      '#SBATCH -o ' + aeJoin(paths.logDir, 'slurm-%j.out'),
      '#SBATCH -e ' + aeJoin(paths.logDir, 'slurm-%j.err'));
  } else if (cfg.scheduler === 'sge') {
    L.push('#$ -N ' + job, '#$ -cwd');
    if (cfg.queue) L.push('#$ -q ' + cfg.queue);
    L.push('#$ -pe smp ' + threads,
      '#$ -o ' + aeJoin(paths.logDir, 'sge-$JOB_ID.log'),
      '#$ -e ' + aeJoin(paths.logDir, 'sge-$JOB_ID.err'));
  } else if (cfg.scheduler === 'pbs') {
    L.push('#PBS -N ' + job);
    if (cfg.queue) L.push('#PBS -q ' + cfg.queue);
    L.push('#PBS -l nodes=1:ppn=' + threads, '#PBS -l walltime=' + time,
      '#PBS -o ' + aeJoin(paths.logDir, 'pbs_$PBS_JOBID.log'),
      '#PBS -e ' + aeJoin(paths.logDir, 'pbs_$PBS_JOBID.err'));
  } else {
    L.push('# 直接运行模式: 没有作业头。别在登录节点跑大样本。');
  }
  return L.join('\n');
}

function aeFill(tpl, map) {
  return tpl.replace(/@@([A-Z0-9_]+)@@/g, (m, k) => (k in map ? String(map[k]) : m));
}

function aeBuildEnv(cfg, paths, T) {
  return aeFill(T.env, {
    PRE_CMD: (cfg.preCmd || '').trim(),
    ENV_NAME: (cfg.envName || '').trim(),
    ALLELE_HOME: paths.home
  });
}

function aeBuildRun(cfg, paths, T) {
  const run = aeFill(T.run, {
    HEADER: aeSchedHeader(cfg, paths),
    QC: cfg.qc === false ? '0' : '1',
    PROJECT: cfg.project || '(未命名)',
    SAMPLE: cfg.sampleName || cfg.project || 'sample',
    DATE: new Date().toISOString().slice(0, 10),
    PROJECT_DIR: paths.projectDir,
    ALLELE_HOME: paths.home,
    OUT_DIR: paths.outDir,
    LOG_DIR: paths.logDir,
    RESULT_DIR: paths.resultDir,
    CONFIG_FILE: paths.configFile,
    ENV_FILE: paths.envFile,
    SAMPLING: String(cfg.sampling || '').trim(),
    FLNC: aeNormPath(cfg.flncFa)
  });
  // 第一行必须是 #!, 否则 sbatch 拒收("This does not look like a batch script")
  return run.replace(/^\s*\n+/, '').replace(/\n*$/, '\n');
}

function aeBuildConfig(cfg, paths, T) {
  return aeFill(T.config, {
    PROJECT: cfg.project || '(未命名)',
    DATE: new Date().toISOString().slice(0, 10),
    REF_CDS: aeNormPath(cfg.refCds),
    REF_GENOME: aeNormPath(cfg.refGenome),
    REF_GTF: aeNormPath(cfg.refGtf),
    REF_TRANSCRIPT: aeNormPath(cfg.refTranscript),
    THREADS: String(cfg.threads).trim() || '10',
    DELIMITER: String(cfg.delimiter || '').trim(),
    SAMPLING: String(cfg.sampling || '').trim(),
    FLNC: aeNormPath(cfg.flncFa),
    MMSEQS: aeNormPath(cfg.mmseqs),
    RSCRIPT_PATH: paths.rScriptPath
  }).replace(/\n*$/, '\n');
}

function aeValidate(cfg, paths) {
  cfg = Object.assign({}, AE_DEFAULTS, cfg);
  const checks = [];
  const add = (level, msg) => checks.push({ level, msg });
  const perr = str('错误'), pwarn = str('注意');

  // ---- 项目与路径 ----
  if (!cfg.project) add('err', str('请填写项目名（会作为目录名）。'));
  else if (!AE_NAME_RE.test(cfg.project)) add('err', str('项目名只能用字母、数字、下划线、点和短横线，且以字母或数字开头。'));
  if (!cfg.workDir) add('err', str('请填写工作目录（服务器上的绝对路径）。'));
  else if (!AE_PATH_RE.test(aeNormPath(cfg.workDir))) add('err', str('工作目录必须是以 / 开头的绝对路径，且不能有空格或特殊字符。'));
  if (!cfg.alleleHome) add('err', str('请填写 Allele-Express_mod 安装目录（里面有 scripts/run.py）。'));
  else if (!AE_PATH_RE.test(aeNormPath(cfg.alleleHome))) add('err', str('安装目录必须是以 / 开头的绝对路径，且不能有空格或特殊字符。'));
  else add('ok', str('安装目录: ') + aeNormPath(cfg.alleleHome) + '/scripts/run.py');

  const pathFields = [
    [str('参考 GTF'), cfg.refGtf, true],
    [str('参考转录本 FASTA'), cfg.refTranscript, true],
    [str('FLNC reads FASTA'), cfg.flncFa, true],
    [str('参考 CDS'), cfg.refCds, false],
    [str('参考基因组'), cfg.refGenome, false]
  ];
  pathFields.forEach(function (x) {
    const label = x[0], p = aeNormPath(x[1]), required = x[2];
    if (!p) { if (required) add('err', label + str(' 没有填写。')); return; }
    if (!AE_PATH_RE.test(p)) { add('err', label + str(' 必须是以 / 开头的绝对路径，不能有空格、引号或 ~ $ * 这类字符。')); return; }
    add('ok', label + str(' 已填写。'));
  });
  if (cfg.mmseqs && !AE_PATH_RE.test(aeNormPath(cfg.mmseqs))) {
    add('err', str('mmseqs 路径必须是以 / 开头的绝对路径，或留空用 PATH。'));
  }

  // ---- 运行参数 ----
  const threads = Number(cfg.threads);
  if (!/^\d+$/.test(String(cfg.threads).trim()) || !(threads >= 1 && threads <= 256)) add('err', str('线程数要写成 1 到 256 之间的整数。'));
  else if (threads > 64) add('warn', str('线程数 ') + threads + str('，确认队列允许这么多核。'));
  else add('ok', str('线程数: ') + threads);

  const delim = String(cfg.delimiter || '').trim();
  if (!delim) add('err', str('请填写同源染色体/基因的分隔符（例如 g）。'));
  else if (!AE_DELIM_RE.test(delim)) add('err', str('分隔符只能是 1 到 3 个字母、数字、下划线、点或短横线。'));
  else add('ok', str('分隔符: ') + delim);

  const toks = String(cfg.sampling || '').trim().split(/\s+/).filter(Boolean);
  if (!toks.length) add('err', str('抽样比例不能为空，例如 0.05 0.1 0.5 1.0。'));
  else if (toks.some(function (x) { return !aeIsNum(x) || !(Number(x) > 0 && Number(x) <= 1); })) add('err', str('抽样比例必须是 0 到 1 之间的小数，用空格分隔。'));
  else add('ok', str('抽样比例: ') + toks.join(' '));

  if (!/^\d+$/.test(String(cfg.memory).trim()) || !(Number(cfg.memory) >= 1 && Number(cfg.memory) <= 4096)) add('err', str('内存要写成 1 到 4096 的整数（单位 GB）。'));
  if (!AE_TIME_RE.test(String(cfg.time).trim())) add('err', str('时限要写成 72:00:00 或 1-12:00:00 这种格式。'));

  if (cfg.scheduler === 'local') add('warn', str('选择了直接运行。大样本请在计算节点上跑，或改用 slurm/qsub。'));
  else if (!cfg.queue) add('warn', str('没有填写队列，作业头里不会有 -p；提交前请在 run 脚本里补上。'));
  else add('ok', str('调度系统: ') + (AE_SCHED_NAME[cfg.scheduler] || cfg.scheduler) + ' / ' + cfg.queue);

  if (cfg.envName && !AE_NAME_RE.test(cfg.envName)) add('err', str('conda 环境名只能用字母、数字、下划线、点和短横线。'));
  else if (!cfg.envName) add('warn', str('没有填环境名，作业将使用提交时的 PATH（可能找不到 pysam / mmseqs）。'));
  else add('ok', str('环境: ') + cfg.envName);

  if (/EASYAE_[A-Z]+_EOF/.test(cfg.preCmd || '')) add('err', str('“额外环境命令”里不能出现 EASYAE_..._EOF 这样的标记（会破坏脚本里的 heredoc）。'));
  if (cfg.preCmd && cfg.preCmd.length > 4000) add('err', str('“额外环境命令”太长了。'));

  if (!cfg.sampleName) add('warn', str('没有填样本名，日志和结果里会用项目名代替。'));
  else if (!AE_NAME_RE.test(cfg.sampleName)) add('warn', str('样本名里有特殊字符，建议只用字母、数字、下划线、点和短横线。'));

  // ---- 提示性观察 ----
  add('ok', str('输出目录: ') + paths.outDir);
  add('warn', str('第一次运行会先跑 mmseqs + minimap2 预比对；如果 ') + aeJoin(paths.outDir, 'homoeologous_groups.ok') + str(' 已存在则自动跳过。'));
  if (!cfg.qc) add('ok', str('已关闭 QC 图（EASYAE_QC=0）。'));
  return checks;
}

function aeGenerate(cfg, T) {
  cfg = Object.assign({}, AE_DEFAULTS, cfg);
  const paths = aePaths(cfg);
  const checks = aeValidate(cfg, paths);

  const config = aeBuildConfig(cfg, paths, T);
  const run = aeBuildRun(cfg, paths, T);
  const submit = aeFill(T.submit, {
    SCRIPT_DIR: paths.scriptDir,
    LOG_DIR: paths.logDir,
    SCHED: cfg.scheduler
  }).replace(/\n*$/, '\n');
  const envfile = aeBuildEnv(cfg, paths, T);
  const deploy = aeFill(T.deploy, {
    PROJECT: cfg.project || '(未命名)',
    SAMPLE: cfg.sampleName || cfg.project || 'sample',
    DATE: new Date().toISOString().slice(0, 10),
    PROJECT_DIR: paths.projectDir,
    ALLELE_HOME: paths.home,
    REF_GTF: aeNormPath(cfg.refGtf),
    REF_TRANSCRIPT: aeNormPath(cfg.refTranscript),
    REF_CDS: aeNormPath(cfg.refCds),
    REF_GENOME: aeNormPath(cfg.refGenome),
    FLNC: aeNormPath(cfg.flncFa),
    DELIMITER: String(cfg.delimiter || '').trim(),
    RSCRIPT_PATH: paths.rScriptPath,
    SCHED: cfg.scheduler,
    QUEUE: String(cfg.queue || '').trim(),
    THREADS: String(cfg.threads || '').trim() || '10',
    MEMORY: String(cfg.memory || '').trim() || '64',
    CONFIG: config.replace(/\n$/, ''),
    RUN: run.replace(/\n$/, ''),
    SUBMIT: submit.replace(/\n$/, ''),
    ENVFILE: envfile.replace(/\n$/, ''),
    READLEN_PY: String(T.readlen || '').replace(/\n$/, '')
  }).replace(/\n*$/, '\n');

  if (!T.readlen || String(T.readlen).length < 200) {
    checks.push({ level: 'err', msg: str('前端模板缺少读长脚本 (tpl-readlen)，请重新运行 src/build.py 生成 static/index.html。') });
  }

  // 结构自检: heredoc 标记不能出现在被嵌入的内容里
  [['config', config], ['run', run], ['submit', submit], ['env', envfile]].forEach(function (pair) {
    if (/EASYAE_(CONFIG|RUN|SUBMIT|ENV|PY)_EOF/.test(pair[1])) {
      checks.push({ level: 'err', msg: str('生成的内容里出现了 heredoc 标记（') + pair[0] + str('），请检查“额外环境命令”。') });
    }
  });

  return {
    checks: checks, cfg: cfg, paths: paths,
    config: config, run: run, submit: submit, deploy: deploy, env: envfile,
    files: [
      { name: 'deploy_alleleexpress.sh', content: deploy },
      { name: 'run_alleleexpress.sh', content: run }
    ],
    install: aeInstallHelp(cfg, paths)
  };
}

function aeInstallHelp(cfg, paths) {
  const home = paths.home || '/path/to/Allele-Express_mod';
  return [
    str('# 1. 把 Allele-Express_mod 放到安装目录（如果还没有）'),
    '# git clone <你的仓库地址> "' + home + '"',
    '',
    str('# 2. 建一个 conda 环境（需要 pandas / numpy / pysam / matplotlib / seaborn / tqdm）'),
    'micromamba create -n ' + (cfg.envName || 'Allele-Express') + ' -c conda-forge -c bioconda \\',
    '    python=3.10 pandas numpy pysam matplotlib seaborn tqdm \\',
    '    r-base=4.4 bioconductor-genomicfeatures bioconductor-tximport r-tidyverse r-data.table \\',
    '    mmseqs2 minimap2 samtools bedtools',
    '',
    str('# 3. 验证（下面每条都能打印路径/版本就算齐了）'),
    'micromamba run -n ' + (cfg.envName || 'Allele-Express') + ' python -c "import pandas, pysam; print(\'ok\')"',
    'micromamba run -n ' + (cfg.envName || 'Allele-Express') + ' Rscript -e "library(GenomicFeatures); cat(\'ok\\n\')"',
    'micromamba run -n ' + (cfg.envName || 'Allele-Express') + ' mmseqs version',
    '',
    str('# 4. 用官方 test/ 目录自检（可选）'),
    'cd "' + home + '/test" && bash run_AlleleExpress.sh'
  ].join('\n');
}
