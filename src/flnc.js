/* ===== 上游流程（0-ccs / 1-read_segmentation / 2-split_QC / 3-demultiplex / 4-refine）=====
   单样本、五个独立脚本：
     0-ccs              subreads -> ccs.bam
     1-read_segmentation  skera split -> segmented.bam
     2-split_QC         pbmm2 + bedtools 覆盖度
     3-demultiplex      lima -> <样本>.fl.bam
     4-refine           isoseq refine + bam2fasta -> <样本>.flnc.fasta
   和 core.js 一样，全部在前端生成，后端只负责上传和执行。
*/
const FLNC_DEFAULTS = {
  project: '', workDir: '', envName: 'Allele-Express', preCmd: '',
  sampleName: '',
  subreadsBam: '', primerFa: '', refCds: '',
  demuxIn: '', flBam: '',
  threads: '10', memory: '35', time: '24:00:00',
  scheduler: 'slurm', queue: '',
  ccsMinPasses: '1', ccsMinLength: '300', ccsMinSnr: '4', ccsMaxLength: '10000', ccsMinRq: '0.9',
  ccsUserParams: '',
  ccsBin: '', skeraBin: '', limaPath: '', cphasing: '', requirePolya: true
};

const FLNC_EXAMPLE = Object.assign({}, FLNC_DEFAULTS, {
  project: 'flnc_demo',
  workDir: '/public/home/yourname/ase_runs',
  sampleName: 'B2-Y-1',
  subreadsBam: '/public/home/yourname/data/B2-Y-1.subreads.bam',
  primerFa: '/public/home/yourname/data/mas_primers.fasta',
  refCds: '/public/home/yourname/DATA/ref/A.cds.fasta',
  queue: 'AMD_9654'
});

function flncPaths(cfg) {
  const workDir = aeNormPath(cfg.workDir);
  const projectDir = aeJoin(workDir || '/path/to/workdir', cfg.project || 'flnc_project');
  const sample = String(cfg.sampleName || 'sample').trim() || 'sample';
  const root = aeJoin(projectDir, '02.work/flnc');
  const ccsDir = aeJoin(root, '0-ccs');
  const segDir = aeJoin(root, '1-read_segmentation');
  const qcDir = aeJoin(root, '2-split_QC');
  const demuxDir = aeJoin(root, '3-demultiplex');
  const refineDir = aeJoin(root, '4-refine');
  return {
    projectDir, root,
    scriptDir: aeJoin(projectDir, '01.script'),
    logDir: aeJoin(projectDir, '04.log'),
    envFile: aeJoin(projectDir, '01.script/easyae_env.sh'),
    ccsDir, ccsBam: aeJoin(ccsDir, 'ccs.bam'),
    segDir, segBam: aeJoin(segDir, 'segmented.bam'),
    qcDir, qcCov: aeJoin(qcDir, 'bed_base_coverage.txt'),
    demuxDir, demuxBam: aeJoin(demuxDir, sample + '.fl.bam'),
    refineDir, flncBam: aeJoin(refineDir, sample + '.flnc.bam'), flncFa: aeJoin(refineDir, sample + '.flnc.fasta'),
    segIn: aeNormPath(cfg.segIn) || aeJoin(ccsDir, 'ccs.bam'),
    qcIn: aeNormPath(cfg.qcIn) || aeJoin(segDir, 'segmented.bam'),
    demuxIn: aeNormPath(cfg.demuxIn) || aeJoin(segDir, 'segmented.bam'),
    flBam: aeNormPath(cfg.flBam) || aeJoin(demuxDir, sample + '.fl.bam'),
    scripts: {
      ccs: 'run_ccs.sh', seg: 'run_read_segmentation.sh', qc: 'run_split_QC.sh',
      demux: 'run_demultiplex.sh', refine: 'run_refine.sh'
    }
  };
}

function flncHeader(cfg, paths, tag) {
  const threads = String(cfg.threads).trim() || '10';
  const mem = String(cfg.memory).trim() || '35';
  const time = String(cfg.time).trim() || '24:00:00';
  const job = ('ae_' + tag + '_' + (cfg.sampleName || cfg.project || 'run'))
    .replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 60);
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

function flncValidate(cfg, paths) {
  cfg = Object.assign({}, FLNC_DEFAULTS, cfg);
  const checks = [];
  const add = (level, msg) => checks.push({ level, msg });

  if (!cfg.project) add('err', '请填写项目名（会作为目录名）。');
  else if (!AE_NAME_RE.test(cfg.project)) add('err', '项目名只能用字母、数字、下划线、点和短横线，且以字母或数字开头。');
  if (!cfg.workDir) add('err', '请填写工作目录（服务器上的绝对路径）。');
  else if (!AE_PATH_RE.test(aeNormPath(cfg.workDir))) add('err', '工作目录必须是以 / 开头的绝对路径，且不能有空格或特殊字符。');

  const sample = String(cfg.sampleName || '').trim();
  if (!sample) add('err', '请填写样本名（用于输入/输出文件名）。');
  else if (!AE_NAME_RE.test(sample)) add('err', '样本名只能用字母、数字、下划线、点和短横线。');

  const pathField = (label, val, required) => {
    const p = aeNormPath(val);
    if (!p) { if (required) add('err', label + ' 没有填写。'); else add('warn', label + ' 没有填写：对应步骤会跳过。'); return; }
    if (!AE_PATH_RE.test(p)) { add('err', label + ' 必须是以 / 开头的绝对路径。'); return; }
    add('ok', label + ' 已填写。');
  };
  pathField('subreads BAM（0-ccs 输入）', cfg.subreadsBam, false);
  pathField('引物 / adapters FASTA', cfg.primerFa, true);
  pathField('参考 CDS（2-split_QC）', cfg.refCds, false);
  if (cfg.demuxIn) pathField('3-demultiplex 输入（自定义）', cfg.demuxIn, true);
  if (cfg.flBam) pathField('4-refine 输入（自定义）', cfg.flBam, true);

  [['ccs', cfg.ccsBin], ['skera', cfg.skeraBin], ['lima', cfg.limaPath], ['bam2fasta', cfg.cphasing]].forEach(function (x) {
    const label = x[0], p = aeNormPath(x[1]);
    if (!p) return;
    if (!AE_PATH_RE.test(p)) add('err', label + ' 路径必须是以 / 开头的绝对路径，或留空自动查找。');
    else add('ok', label + ' 用: ' + p);
  });

  const threads = Number(cfg.threads);
  if (!/^\d+$/.test(String(cfg.threads).trim()) || !(threads >= 1 && threads <= 256)) add('err', '线程数要写成 1 到 256 之间的整数。');
  else add('ok', '线程数: ' + threads);
  if (!/^\d+$/.test(String(cfg.memory).trim()) || !(Number(cfg.memory) >= 1 && Number(cfg.memory) <= 4096)) add('err', '内存要写成 1 到 4096 的整数（单位 GB）。');
  if (!AE_TIME_RE.test(String(cfg.time).trim())) add('err', '时限要写成 24:00:00 或 1-12:00:00 这种格式。');

  if (cfg.scheduler === 'local') add('warn', '选择了直接运行。ccs/skera/lima 都很吃资源，建议用 slurm/sge/pbs。');
  else if (!cfg.queue) add('warn', '没有填写队列，作业头里不会有 -p。');
  else add('ok', '调度系统: ' + (AE_SCHED_NAME[cfg.scheduler] || cfg.scheduler) + ' / ' + cfg.queue);

  if (cfg.envName && !AE_NAME_RE.test(cfg.envName)) add('err', 'conda 环境名只能用字母、数字、下划线、点和短横线。');
  else if (!cfg.envName) add('warn', '没有填环境名，作业将使用提交时的 PATH。');
  else add('ok', '环境: ' + cfg.envName);

  if (/EASYAE_[A-Z]+_EOF/.test(cfg.preCmd || '')) add('err', '“额外环境命令”里不能出现 EASYAE_..._EOF 这样的标记。');
  if (cfg.preCmd && cfg.preCmd.length > 4000) add('err', '“额外环境命令”太长了。');

  const ccsNum = [['minPasses', cfg.ccsMinPasses, 0, 1000], ['minLength', cfg.ccsMinLength, 0, 1000000],
    ['minSnr', cfg.ccsMinSnr, 0, 1000], ['maxLength', cfg.ccsMaxLength, 1, 10000000], ['minRq', cfg.ccsMinRq, 0, 1]];
  ccsNum.forEach(function (x) {
    const v = String(x[1]).trim();
    if (!/^\d+(\.\d+)?$/.test(v) || !(Number(v) >= x[2] && Number(v) <= x[3])) add('err', 'ccs 参数 ' + x[0] + ' 不在合理范围（' + x[2] + '–' + x[3] + '）。');
  });
  if (/EASYAE_[A-Z]+_EOF/.test(cfg.ccsUserParams || '')) add('err', 'ccs 额外参数里不能出现 EASYAE_..._EOF 标记。');

  add('ok', '0-ccs 输出: ' + paths.ccsBam);
  add('ok', '1-read_segmentation 输出: ' + paths.segBam);
  add('ok', '2-split_QC 覆盖度: ' + paths.qcCov);
  add('ok', '3-demultiplex 输出: ' + paths.demuxBam);
  add('ok', '4-refine 输出: ' + paths.flncBam);
  add('ok', '最终 FASTA（填给 5-express）: ' + paths.flncFa);
  if (cfg.scheduler === 'slurm') {
    add('warn', '内存建议不超过「线程数 × 每核上限」。比如 AMD_9654 每核 3.6G，10 线程最多 35G；部署脚本会再检查一次。');
  }
  return checks;
}

function flncGenerate(cfg, T) {
  cfg = Object.assign({}, FLNC_DEFAULTS, cfg);
  const paths = flncPaths(cfg);
  const checks = flncValidate(cfg, paths);
  const sample = String(cfg.sampleName || 'sample').trim() || 'sample';
  const threads = String(cfg.threads).trim() || '10';
  const common = {
    PROJECT: cfg.project || '(未命名)',
    SAMPLE: sample,
    DATE: new Date().toISOString().slice(0, 10),
    PROJECT_DIR: paths.projectDir,
    LOG_DIR: paths.logDir,
    THREADS: threads,
    ENV_FILE: paths.envFile,
    PRIMER: aeNormPath(cfg.primerFa)
  };
  const finish = s => s.replace(/^\s*\n+/, '').replace(/\n*$/, '\n');

  const ccs = finish(aeFill(T.flncCcs, Object.assign({}, common, {
    HEADER: flncHeader(cfg, paths, 'ccs'),
    OUT_DIR: paths.ccsDir,
    SUBBAM: aeNormPath(cfg.subreadsBam),
    CCS_BIN: aeNormPath(cfg.ccsBin),
    MIN_PASSES: String(cfg.ccsMinPasses).trim(),
    MIN_LENGTH: String(cfg.ccsMinLength).trim(),
    MIN_SNR: String(cfg.ccsMinSnr).trim(),
    MAX_LENGTH: String(cfg.ccsMaxLength).trim(),
    MIN_RQ: String(cfg.ccsMinRq).trim(),
    USER_PARAMS: String(cfg.ccsUserParams || '').trim()
  })));

  const seg = finish(aeFill(T.flncSeg, Object.assign({}, common, {
    HEADER: flncHeader(cfg, paths, 'seg'),
    OUT_DIR: paths.segDir,
    SEG_IN: paths.segIn,
    SKERA_BIN: aeNormPath(cfg.skeraBin)
  })));

  const qc = finish(aeFill(T.flncQc, Object.assign({}, common, {
    HEADER: flncHeader(cfg, paths, 'qc'),
    OUT_DIR: paths.qcDir,
    QC_IN: paths.qcIn,
    CDS: aeNormPath(cfg.refCds)
  })));

  const demux = finish(aeFill(T.flncDemux, Object.assign({}, common, {
    HEADER: flncHeader(cfg, paths, 'demux'),
    OUT_DIR: paths.demuxDir,
    RAW_BAM: paths.demuxIn,
    LIMA_PATH: aeNormPath(cfg.limaPath)
  })));

  const refine = finish(aeFill(T.flncRefine, Object.assign({}, common, {
    HEADER: flncHeader(cfg, paths, 'refine'),
    OUT_DIR: paths.refineDir,
    FL_BAM: paths.flBam,
    CPHASING: aeNormPath(cfg.cphasing),
    REQUIRE_POLYA: cfg.requirePolya === false ? '0' : '1'
  })));

  const envfile = aeFill(T.env, {
    PRE_CMD: (cfg.preCmd || '').trim(),
    ENV_NAME: (cfg.envName || '').trim(),
    ALLELE_HOME: paths.projectDir
  });

  const deploy = finish(aeFill(T.flncDeploy, {
    PROJECT: cfg.project || '(未命名)',
    SAMPLE: sample,
    DATE: new Date().toISOString().slice(0, 10),
    PROJECT_DIR: paths.projectDir,
    SUBBAM: aeNormPath(cfg.subreadsBam),
    PRIMER: aeNormPath(cfg.primerFa),
    CDS: aeNormPath(cfg.refCds),
    DEMUX_IN: paths.demuxIn,
    FL_BAM: paths.flBam,
    CCS_BIN: aeNormPath(cfg.ccsBin),
    SKERA_BIN: aeNormPath(cfg.skeraBin),
    LIMA_PATH: aeNormPath(cfg.limaPath),
    CPHASING: aeNormPath(cfg.cphasing),
    ENVFILE: envfile.replace(/\n$/, ''),
    CCS: ccs.replace(/\n$/, ''),
    SEG: seg.replace(/\n$/, ''),
    QC: qc.replace(/\n$/, ''),
    DEMUX: demux.replace(/\n$/, ''),
    REFINE: refine.replace(/\n$/, '')
  }));

  // 只检查被嵌入的内容；deploy 本身就包含 heredoc 标记
  [['ccs', ccs], ['seg', seg], ['qc', qc], ['demux', demux], ['refine', refine], ['env', envfile]].forEach(function (pair) {
    if (/EASYAE_(CCS|SEG|QC|DEMUX|REFINE|ENV)_EOF/.test(pair[1])) {
      checks.push({ level: 'err', msg: '生成的内容里出现了 heredoc 标记（' + pair[0] + '），请检查“额外环境命令”。' });
    }
  });

  return {
    cfg: cfg, paths: paths, checks: checks,
    ccs: ccs, seg: seg, qc: qc, demux: demux, refine: refine, deploy: deploy, env: envfile,
    files: [
      { name: 'deploy_flnc.sh', content: deploy },
      { name: paths.scripts.ccs, content: ccs },
      { name: paths.scripts.seg, content: seg },
      { name: paths.scripts.qc, content: qc },
      { name: paths.scripts.demux, content: demux },
      { name: paths.scripts.refine, content: refine }
    ]
  };
}
