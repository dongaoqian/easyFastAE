/* ===== 环境与测试：安装脚本 + 自检脚本 ===== */
const SETUP_DEFAULTS = {
  workDir: '', alleleHome: '', envName: 'Allele-Express',
  method: 'auto', python: '3.10', envDir: '', recreate: false, threads: '2'
};

function setupPaths(cfg) {
  const work = aeNormPath(cfg.workDir);
  const dir = aeJoin(work || '/path/to/workdir', '.easyfastae_setup');
  return {
    work,
    dir,
    installScript: aeJoin(dir, 'install.sh'),
    installLog: aeJoin(dir, 'install.sh.log'),
    envFile: aeJoin(dir, 'easyae_env.sh'),
    selftestPy: aeJoin(dir, 'selftest.py'),
    selftestScript: aeJoin(dir, 'selftest.sh'),
    selftestLog: aeJoin(dir, 'selftest.sh.log')
  };
}

function setupValidate(cfg, paths) {
  cfg = Object.assign({}, SETUP_DEFAULTS, cfg);
  const checks = [];
  const add = (level, msg) => checks.push({ level, msg });

  if (!cfg.workDir) add('err', '请填写工作目录（服务器上的绝对路径）。');
  else if (!AE_PATH_RE.test(aeNormPath(cfg.workDir))) add('err', '工作目录必须是以 / 开头的绝对路径，且不能有空格或特殊字符。');
  if (cfg.alleleHome) {
    if (!AE_PATH_RE.test(aeNormPath(cfg.alleleHome))) add('err', 'Allele-Express 安装目录必须是以 / 开头的绝对路径。');
    else add('ok', '自检会用: ' + aeNormPath(cfg.alleleHome) + '/scripts/run.py');
  } else {
    add('warn', '没有填 Allele-Express 安装目录：安装可以用，但自检会跳过 run.py。');
  }
  if (!cfg.envName) add('err', '请填写 conda 环境名。');
  else if (!AE_NAME_RE.test(cfg.envName)) add('err', 'conda 环境名只能用字母、数字、下划线、点和短横线。');
  else add('ok', '环境: ' + cfg.envName);

  if (!/^\d+\.\d+$/.test(String(cfg.python).trim())) add('err', 'Python 版本写成 3.10 这种格式。');
  if (cfg.envDir) {
    if (!AE_PATH_RE.test(aeNormPath(cfg.envDir))) add('err', '环境目录必须是以 / 开头的绝对路径。');
    else add('ok', '环境目录: ' + aeNormPath(cfg.envDir));
  }
  if (!/^\d+$/.test(String(cfg.threads).trim()) || !(Number(cfg.threads) >= 1 && Number(cfg.threads) <= 64)) {
    add('err', '自检线程数写成 1 到 64 的整数。');
  }
  if (['auto', 'micromamba', 'mamba', 'conda'].indexOf(cfg.method) < 0) add('err', '未知的安装方式。');

  add('ok', '安装脚本和日志: ' + paths.dir);
  return checks;
}

function setupInstallScript(cfg, T) {
  cfg = Object.assign({}, SETUP_DEFAULTS, cfg);
  const paths = setupPaths(cfg);
  return aeFill(T.install, {
    ENV_NAME: (cfg.envName || '').trim(),
    ENV_DIR: aeNormPath(cfg.envDir),
    PY_VER: String(cfg.python || '').trim(),
    METHOD: cfg.method,
    RECREATE: cfg.recreate ? '1' : '0',
    WORK: paths.dir,
    DATE: new Date().toISOString().slice(0, 10)
  }).replace(/^\s*\n+/, '').replace(/\n*$/, '\n');
}

function setupEnvScript(cfg, T) {
  cfg = Object.assign({}, SETUP_DEFAULTS, cfg);
  return aeFill(T.env, {
    PRE_CMD: '',
    ENV_NAME: (cfg.envName || '').trim(),
    ALLELE_HOME: aeNormPath(cfg.alleleHome) || setupPaths(cfg).dir
  });
}

function setupSelftestScript(cfg, T) {
  cfg = Object.assign({}, SETUP_DEFAULTS, cfg);
  const paths = setupPaths(cfg);
  const lines = [
    '#!/usr/bin/env bash',
    '# easyFastAE 环境自检（由界面生成，在服务器上后台执行）',
    'set -uo pipefail',
    'DIR="' + paths.dir + '"',
    'WORK="' + paths.work + '"',
    'ALLELE_HOME="' + aeNormPath(cfg.alleleHome) + '"',
    'THREADS="' + String(cfg.threads || '2').trim() + '"',
    'cd "$DIR" || { echo "进不了目录: $DIR"; exit 2; }',
    '[ -f ./easyae_env.sh ] && source ./easyae_env.sh',
    '[ -f ./selftest.py ] || { echo "缺少 selftest.py"; exit 3; }',
    '[ -s "$ALLELE_HOME/scripts/run.py" ] || { echo "找不到 $ALLELE_HOME/scripts/run.py"; exit 4; }',
    'python ./selftest.py "$ALLELE_HOME" "$WORK" "$THREADS"',
    'rc=$?',
    'echo ">>> DONE rc=$rc"',
    'exit $rc'
  ];
  return lines.join('\n') + '\n';
}

function setupGenerate(cfg, T) {
  cfg = Object.assign({}, SETUP_DEFAULTS, cfg);
  const paths = setupPaths(cfg);
  const checks = setupValidate(cfg, paths);
  return {
    cfg, paths, checks,
    install: setupInstallScript(cfg, T),
    env: setupEnvScript(cfg, T),
    selftest: setupSelftestScript(cfg, T),
    selftestPy: String(T.selftestPy || '')
  };
}
