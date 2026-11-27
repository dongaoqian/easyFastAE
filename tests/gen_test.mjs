/* 生成逻辑测试: node tests/gen_test.mjs
   1) 载入 src/core.js（在 new Function 里执行，模拟浏览器全局）
   2) 用真实测试数据的路径生成 config.ini / run / submit / deploy
   3) bash -n 语法检查 + configparser 解析检查 + 占位符残留检查
*/
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');

const T = {
  config: read('tpl-config.txt'),
  run: read('tpl-run.txt'),
  submit: read('tpl-submit.txt'),
  deploy: read('tpl-deploy.txt'),
  env: read('tpl-env.txt'),
  readlen: read('plot_read_lengths.py')
};

const core = new Function(read('core.js') + '\nreturn {AE_DEFAULTS, AE_EXAMPLE, aeGenerate, aePaths};')();
const { AE_DEFAULTS, AE_EXAMPLE, aeGenerate, aePaths } = core;

let failed = 0;
function check(name, cond, extra = '') {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (extra ? '\n       ' + extra : '')); failed++; }
}
function countRe(str, re) {
  const m = str.match(re);
  return m ? m.length : 0;
}

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-gen-'));

/* ---------- A. 用真实参考路径生成 ---------- */
const REF = '/public/home/user/DATA/02.AT/1001Genomes/AlleleExpress_7_ploidy';
const cfg = Object.assign({}, AE_DEFAULTS, {
  project: 'e2e_at7',
  workDir: OUT,
  alleleHome: '/public/home/user/software/Allele-Express_mod',
  envName: 'Allele-Express',
  refGtf: REF + '/gtf/clean/gname/A.genes.gtf',
  refTranscript: REF + '/trans/A.trans.fasta',
  refCds: REF + '/cds/A.cds.fasta',
  refGenome: REF + '/genome/clean/gname/A.genome.fasta',
  flncFa: '/public/home/user/project/06.RNA-seq_quant/01.data_sim/test/A.simulated_ISO-seq_reads.fa',
  sampleName: 'A_sim',
  delimiter: 'g',
  threads: '10',
  sampling: '0.05 0.1 0.2 0.4 0.6 0.8 1.0',
  mmseqs: '/public/home/user/.local/share/mamba/envs/Allele-Express/bin/mmseqs',
  scheduler: 'slurm',
  queue: 'AMD_9654',
  memory: '64',
  time: '72:00:00',
  qc: true
});

console.log('\nA. 正常配置');
const g = aeGenerate(cfg, T);
const errs = g.checks.filter(c => c.level === 'err');
check('没有错误项', errs.length === 0, errs.map(e => e.msg).join(' | '));
check('paths.projectDir 正确', g.paths.projectDir === OUT + '/e2e_at7', g.paths.projectDir);
check('outDir = 02.work/express_out', g.paths.outDir.endsWith('/02.work/express_out'), g.paths.outDir);
check('config 无占位符残留', countRe(g.config, /@@[A-Z0-9_]+@@/g) === 0);
check('run 无占位符残留', countRe(g.run, /@@[A-Z0-9_]+@@/g) === 0);
check('deploy 无占位符残留', countRe(g.deploy, /@@[A-Z0-9_]+@@/g) === 0);
check('config 里 ref_transcript_quant = true', /ref_transcript_quant = true/.test(g.config));
check('config 里 delimiter = g', /^delimiter = g$/m.test(g.config));
check('config 里 flnc_fa_file 指向 FLNC', g.config.includes('flnc_fa_file = ' + cfg.flncFa));
check('config 里 r_script_path = 安装目录/scripts', g.config.includes('r_script_path = ' + cfg.alleleHome + '/scripts'));
check('run 里有 sbatch 头', g.run.includes('#SBATCH -p AMD_9654') && g.run.includes('#SBATCH --cpus-per-task') === false);
check('run 里有 --ntasks-per-node=10', g.run.includes('#SBATCH --ntasks-per-node=10'));
check('run 里有 run.py 调用', g.run.includes('scripts/run.py" --config'));
check('run 里 QC=1', g.run.includes('export EASYAE_QC="1"'));
check('deploy 里 source 环境脚本', g.deploy.includes('source 01.script/easyae_env.sh'));
check('deploy 里预览 submit', g.deploy.includes('bash 01.script/submit.sh'));
check('deploy 里带读长脚本', g.deploy.includes('cat > 01.script/plot_read_lengths.py'));
check('读长脚本无占位符残留', !/@@[A-Z0-9_]+@@/.test(g.deploy.split('EASYAE_READLEN_EOF')[1].split('EASYAE_READLEN_EOF')[0]));
check('env 里环境名', g.env.includes('AE_ENV_NAME="Allele-Express"'));
check('env 里 mmseqs 查找函数', g.env.includes('_easyae_env_path'));

const dir = path.join(OUT, 'e2e_at7', '01.script');
fs.mkdirSync(dir, { recursive: true });
const files = {
  'config.ini': g.config,
  'run_alleleexpress.sh': g.run,
  'submit.sh': g.submit,
  'deploy_alleleexpress.sh': g.deploy,
  'easyae_env.sh': g.env
};
for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);

for (const sh of ['run_alleleexpress.sh', 'submit.sh', 'deploy_alleleexpress.sh', 'easyae_env.sh']) {
  const r = spawnSync('bash', ['-n', path.join(dir, sh)], { encoding: 'utf8' });
  check('bash -n ' + sh, r.status === 0, r.stderr.trim());
}
// sbatch 要求 #! 必须在第 1 行; 构建产物里模板前多一个换行会让作业提交失败
check('run 脚本第一行是 shebang', g.run.startsWith('#!'), JSON.stringify(g.run.slice(0, 12)));
check('run 脚本第 1 行无前导空行', /^#!\/usr\/bin\/env bash\n/.test(g.run), JSON.stringify(g.run.slice(0, 24)));
check('deploy 里 run 的 heredoc 紧跟 shebang',
  g.deploy.includes("<<'EASYAE_RUN_EOF'\n#!"), JSON.stringify(g.deploy.slice(g.deploy.indexOf('EASYAE_RUN_EOF') - 40, g.deploy.indexOf('EASYAE_RUN_EOF') + 12)));

/* configparser 解析 + 关键键存在 */
const py = `
import configparser, json, sys
c = configparser.ConfigParser()
c.read(${JSON.stringify(path.join(dir, 'config.ini'))})
keys = {
  "sections": c.sections(),
  "ref_gtf": c["ref_data"]["ref_gtf"],
  "ref_transcript": c["ref_data"]["ref_transcript"],
  "threads": c["5-express"]["threads"],
  "delimiter": c["5-express"]["delimiter"],
  "flnc": c["5-express"]["flnc_fa_file"],
  "r_script": c["5-express"]["r_script_path"],
  "mod5": c["module_availability"].getboolean("ref_transcript_quant"),
  "sampling": c["5-express"]["sampling_proportions"],
}
print(json.dumps(keys, ensure_ascii=False))
`;
const r = spawnSync('python3', ['-I', '-c', py], { encoding: 'utf8' });
check('configparser 能解析', r.status === 0, r.stderr.trim());
if (r.status === 0) {
  const j = JSON.parse(r.stdout);
  check('8 个段齐全（不再写 6-AlleleFinder）', j.sections.length === 8 && !j.sections.includes('6-AlleleFinder'), JSON.stringify(j.sections));
  check('ref_gtf 原样保留', j.ref_gtf === cfg.refGtf);
  check('threads = 10', j.threads === '10');
  check('sampling 保留官方写法（带引号）', j.sampling.replace(/"/g, '') === cfg.sampling, j.sampling);
  check('module ref_transcript_quant = True', j.mod5 === true);
}

/* ---------- B. 空表单应报错 ---------- */
console.log('\nB. 空表单');
const gb = aeGenerate({}, T);
check('有空字段时至少 3 个错误', gb.checks.filter(c => c.level === 'err').length >= 3,
  gb.checks.filter(c => c.level === 'err').map(e => e.msg).join(' | '));
check('提示缺项目名', gb.checks.some(c => c.msg.includes('项目名')));

/* ---------- C. heredoc 标记注入 ---------- */
console.log('\nC. 恶意/错误输入');
const gc = aeGenerate(Object.assign({}, cfg, { preCmd: 'echo x\nEASYAE_CONFIG_EOF\nrm -rf /' }), T);
check('preCmd 注入 heredoc 标记被拦下', gc.checks.some(c => c.level === 'err' && c.msg.includes('heredoc')));

/* ---------- D. local / sge 作业头 ---------- */
console.log('\nD. 调度系统');
const gd = aeGenerate(Object.assign({}, cfg, { scheduler: 'sge', queue: 'smp' }), T);
check('sge 头是 #$', gd.run.includes('#$ -pe smp 10') && gd.run.includes('#$ -q smp'));
const ge = aeGenerate(Object.assign({}, cfg, { scheduler: 'local' }), T);
check('local 没有作业头', !ge.run.includes('#SBATCH') && !ge.run.includes('#$ -N') && !ge.run.includes('#PBS -N'));

/* ---------- E. QC 关闭 ---------- */
console.log('\nE. QC 开关');
const gf = aeGenerate(Object.assign({}, cfg, { qc: false }), T);
check('QC=0 写进脚本', gf.run.includes('export EASYAE_QC="0"'));

/* ---------- F. 模板里的 heredoc 标记和内容不冲突 ---------- */
console.log('\nF. 结构');
check('deploy 的 4 个 heredoc 标记都在', ['EASYAE_CONFIG_EOF', 'EASYAE_ENV_EOF', 'EASYAE_RUN_EOF', 'EASYAE_SUBMIT_EOF']
  .every(m => g.deploy.split(m).length === 3));

/* ---------- G. 上游流程（0-ccs / 1 / 2 / 3 / 4） ---------- */
console.log('\nG. 上游流程');
const FT = {
  flncCcs: read('tpl-flnc-ccs.txt'),
  flncSeg: read('tpl-flnc-seg.txt'),
  flncQc: read('tpl-flnc-qc.txt'),
  flncDemux: read('tpl-flnc-demux.txt'),
  flncRefine: read('tpl-flnc-refine.txt'),
  flncDeploy: read('tpl-flnc-deploy.txt'),
  env: read('tpl-env.txt')
};
const flncMod = new Function(read('core.js') + '\n' + read('flnc.js') +
  '\nreturn {flncGenerate, FLNC_DEFAULTS};')();
const fcfg = Object.assign({}, flncMod.FLNC_DEFAULTS, {
  project: 'flnc_t', workDir: '/tmp/x', sampleName: 'S1',
  subreadsBam: '/data/S1.subreads.bam', primerFa: '/data/primers.fa', refCds: '/data/A.cds.fasta',
  threads: '10', memory: '35', queue: 'AMD_9654', limaPath: '/opt/lima'
});
const fg = flncMod.flncGenerate(fcfg, FT);
check('生成无错误', !fg.checks.some(c => c.level === 'err'),
  JSON.stringify(fg.checks.filter(c => c.level === 'err').map(c => c.msg)));
for (const key of ['ccs', 'seg', 'qc', 'demux', 'refine']) {
  check(key + ' 第一行是 shebang', fg[key].startsWith('#!/usr/bin/env bash'), JSON.stringify(fg[key].slice(0, 20)));
}
check('五个脚本都没有残留占位符',
  ['ccs', 'seg', 'qc', 'demux', 'refine'].every(k => !/@@[A-Z_]+@@/.test(fg[k])));
check('deploy 有 5 个 heredoc 且紧跟 shebang',
  ['EASYAE_CCS_EOF', 'EASYAE_SEG_EOF', 'EASYAE_QC_EOF', 'EASYAE_DEMUX_EOF', 'EASYAE_REFINE_EOF']
    .every(m => fg.deploy.includes("<<'" + m + "'\n#!")));
check('ccs 用 6.x 参数', fg.ccs.includes('--skip-polish') && fg.ccs.includes('--min-passes')
  && fg.ccs.includes('--min-snr') && fg.ccs.includes('--log-file') && fg.ccs.includes('--report-file'));
check('ccs 参数值写进脚本', fg.ccs.includes('MIN_LENGTH="300"') && fg.ccs.includes('MIN_RQ="0.9"'));
check('seg 输入默认接 0-ccs', fg.seg.includes('SEG_IN="/tmp/x/flnc_t/02.work/flnc/0-ccs/ccs.bam"'));
check('qc 输入默认接 segmented.bam', fg.qc.includes('QC_IN="/tmp/x/flnc_t/02.work/flnc/1-read_segmentation/segmented.bam"'));
check('demux 输入默认接 segmented.bam', fg.demux.includes('RAW_BAM="/tmp/x/flnc_t/02.work/flnc/1-read_segmentation/segmented.bam"'));
check('demux 会挑 barcode 对', fg.demux.includes('--*.bam') && fg.demux.includes('ln -sfn'));
check('refine 有 samtools 兜底', fg.refine.includes('samtools fasta'));
check('提示把 FASTA 填给 5-express', fg.refine.includes('FLNC reads FASTA'));

const fdir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-flnc-'));
for (const f of fg.files) fs.writeFileSync(path.join(fdir, f.name), f.content);
fs.writeFileSync(path.join(fdir, 'easyae_env.sh'), fg.env);
for (const sh of fg.files.map(f => f.name).concat('easyae_env.sh')) {
  const r = spawnSync('bash', ['-n', path.join(fdir, sh)], { encoding: 'utf8' });
  check('bash -n ' + sh, r.status === 0, r.stderr.trim());
}


/* ---------- H. 环境与测试（安装 / 自检脚本） ---------- */
const setupMod = new Function(
  read('core.js') + '\n' + read('setup.js') + '\nreturn { setupGenerate };')();
const ST = {
  install: read('tpl-install.txt'),
  env: read('tpl-env.txt'),
  selftestPy: read('selftest.py')
};
const sg = setupMod.setupGenerate({
  workDir: '/tmp/st_test', alleleHome: '/opt/Allele-Express', envName: 'Allele-Express',
  python: '3.10', method: 'auto', envDir: '', recreate: false, threads: '2'
}, ST);

check('setup 检查无错误', sg.checks.every(c => c.level !== 'err'),
  JSON.stringify(sg.checks.filter(c => c.level === 'err')));
check('install 没有残留占位符', !/@@[A-Z_]+@@/.test(sg.install));
check('install 用 micromamba 优先', sg.install.includes('for t in micromamba mamba conda'));
check('install 写进了环境名和 Python 版本',
  sg.install.includes('ENV_NAME="Allele-Express"') && sg.install.includes('PY_VER="3.10"'));
check('install 会验证四件套', ['mmseqs', 'minimap2', 'samtools', 'bedtools'].every(b => sg.install.includes('$b')));
check('install 以 DONE 结尾', sg.install.includes('>>> DONE OK') && sg.install.includes('>>> DONE FAIL'));
check('selftest.sh 第一行是 shebang', sg.selftest.startsWith('#!/usr/bin/env bash'));
check('selftest.sh 调用 run.py 的包装脚本', sg.selftest.includes('python ./selftest.py "$ALLELE_HOME" "$WORK" "$THREADS"'));
check('selftest.py 会输出 SELFTEST_JSON', sg.selftestPy.includes('SELFTEST_JSON'));
check('selftest.py 跑 5-express 四张表', ['gene_counts.txt', 'transcript_counts.txt', 'trans2gene.txt', 'trans2trans.txt']
  .every(t => sg.selftestPy.includes(t)));
check('selftest.py 不写 6-AlleleFinder', !sg.selftestPy.includes('AlleleFinder'));

const sdir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-setup-'));
fs.writeFileSync(path.join(sdir, 'install.sh'), sg.install);
fs.writeFileSync(path.join(sdir, 'selftest.sh'), sg.selftest);
for (const sh of ['install.sh', 'selftest.sh']) {
  const r = spawnSync('bash', ['-n', path.join(sdir, sh)], { encoding: 'utf8' });
  check('bash -n ' + sh, r.status === 0, r.stderr.trim());
}

console.log('\n生成的文件在: ' + dir);
console.log(failed ? ('\n失败 ' + failed + ' 项') : '\n全部通过');
process.exit(failed ? 1 : 0);
