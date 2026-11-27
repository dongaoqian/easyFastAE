/* ===== 流程生成页 ===== */
const GEN_IDS = ['project', 'workDir', 'alleleHome', 'envName', 'preCmd', 'refGtf', 'refTranscript',
  'refCds', 'refGenome', 'flncFa', 'sampleName', 'delimiter', 'threads', 'sampling',
  'mmseqs', 'rScriptPath', 'scheduler', 'queue', 'memory', 'time'];
let lastGen = null, genTimer = null;
let T = null;

function loadTemplates() {
  const tpl = id => { const el = $(id); return el ? el.textContent : ''; };  // 缺模板时降级为空串，由 aeGenerate 报错，而不是让 boot 直接崩
  T = {
    config: tpl('tpl-config'),
    run: tpl('tpl-run'),
    submit: tpl('tpl-submit'),
    deploy: tpl('tpl-deploy'),
    env: tpl('tpl-env'),
    readlen: tpl('tpl-readlen')
  };
}

function readCfg() {
  const cfg = {};
  GEN_IDS.forEach(k => { const el = $(k); cfg[k] = el ? String(el.value).trim() : ''; });
  cfg.qc = $('qc').checked;
  return cfg;
}
function loadCfg(cfg) {
  GEN_IDS.forEach(k => { const el = $(k); if (el && cfg[k] != null) el.value = cfg[k]; });
  $('qc').checked = cfg.qc !== false;
  updateGen();
}
function cfgHasErr() { return lastGen.checks.some(c => c.level === 'err'); }

function updateGen() {
  const cfg = readCfg();
  lastGen = aeGenerate(cfg, T);
  lastGen.cfg = cfg;
  LS.set('easyae.cfg', cfg);
  renderGen();
}

function renderGen() {
  $('p-checks').innerHTML = checksHtml(lastGen, '检查清单');
  $('p-config').innerHTML = blk('config', 'config.ini', lastGen.config) +
    '<p class="note muted">会写到 <code>' + esc(lastGen.paths.configFile) + '</code>。' +
    '只有 <code>[ref_data] ref_gtf/ref_transcript</code> 和 <code>[5-express] threads/delimiter/flnc_fa_file/r_script_path</code> 会被读取。</p>';
  $('p-run').innerHTML = blk('run', 'run_alleleexpress.sh', lastGen.run) +
    '<p class="note muted">头部已按 <b>' + esc(lastGen.cfg.scheduler) + '</b> 生成；日志写到 <code>' + esc(lastGen.paths.logDir) + '</code>。' +
    '结果归档到 <code>' + esc(lastGen.paths.resultDir) + '/table</code>。<code>EASYAE_QC=0</code> 可跳过 QC 图。</p>';
  $('p-deploy').innerHTML = blk('deploy', 'deploy_alleleexpress.sh', lastGen.deploy) +
    '<p class="note muted">建目录 → 写 config/环境/运行/提交脚本 → 检查软件、R 包、参考数据、分隔符 → 预览提交命令。<b>不会提交作业</b>。</p>';
  $('p-submit').innerHTML = blk('submit', 'submit.sh', lastGen.submit) +
    '<p class="note muted">直接运行只打印预览；加 <code>--go</code> 才真正提交。业务代码里这个参数是白名单里唯一允许的。</p>';
  $('p-install').innerHTML = blk('install', '环境安装参考', lastGen.install) +
    '<p class="note muted">这是一份可直接照着改的参考，不是自动安装脚本。</p>';
  ['p-config', 'p-run', 'p-deploy', 'p-submit', 'p-install'].forEach(id => i18nRefresh($(id)));
  const pc = $('p-cluster');
  if (!pc.hidden) { if (pc._refresh) pc._refresh(); else renderGenRemote(); }
}

function renderGenRemote() {
  remotePanel($('p-cluster'), {
    id: 'rg',
    apply: c => {
      const cfg = readCfg();
      if (c.workdir) cfg.workDir = c.workdir;
      if (c.allele_home) cfg.alleleHome = c.allele_home;
      if (c.env_name) cfg.envName = c.env_name;
      if (c.queue) cfg.queue = c.queue;
      cfg.scheduler = c.scheduler;
      loadCfg(cfg);
    },
    warn: c => (lastGen && c.scheduler !== lastGen.cfg.scheduler)
      ? tr('注意：表单里的调度系统（{*}）和这个连接（{*}）不一致，生成的作业头会对不上。').replace('{*}', lastGen.cfg.scheduler).replace('{*}', c.scheduler) : '',
    logDir: () => lastGen ? lastGen.paths.logDir : '',
    steps: [
      {
        title: tr('1. 上传并运行部署脚本'),
        desc: tr('建目录、写 config.ini、检查软件和参考数据、生成运行脚本。不会提交作业。'),
        label: tr('上传并运行'), primary: true,
        check: () => cfgHasErr() ? '检查清单里还有错误，请先处理' : '',
        run: async c => {
          const dir = lastGen.paths.scriptDir;
          await api('POST', '/api/clusters/' + c.id + '/upload',
            { dir, files: [{ name: 'deploy_alleleexpress.sh', content: lastGen.deploy }] });
          return fmtExec(await api('POST', '/api/clusters/' + c.id + '/exec',
            { dir, action: 'bash', script: 'deploy_alleleexpress.sh' }));
        }
      },
      {
        title: tr('2. 提交作业'),
        desc: tr('运行 submit.sh --go。请先完成第 1 步并确认检查全部通过。'),
        label: tr('提交作业'), arm: true,
        check: () => cfgHasErr() ? '检查清单里还有错误，请先处理' : '',
        run: async c => fmtExec(await api('POST', '/api/clusters/' + c.id + '/exec',
          { dir: lastGen.paths.scriptDir, action: 'bash', script: 'submit.sh', args: ['--go'] }))
      },
      {
        title: tr('3. 查看作业状态'),
        desc: tr('列出你账号下排队和运行的作业。'),
        label: tr('刷新状态'),
        run: async c => {
          const r = await api('POST', '/api/clusters/' + c.id + '/jobs', {});
          return (r.output || '').trim() || tr('当前没有排队或运行中的作业。');
        }
      },
      {
        title: tr('4. 读取结果摘要'),
        desc: tr('在服务器上跑只读汇总脚本，把统计量读回来（不下载大表）。'),
        label: tr('读取摘要'),
        run: async c => {
          const r = await api('POST', '/api/clusters/' + c.id + '/summary', { dir: lastGen.paths.outDir });
          const s = r.summary;
          return [tr('基因: {*} 行, 非零 {*}, TPM 中位数 {*}').replace('{*}', s.gene.rows).replace('{*}', s.gene.nonzero).replace('{*}', s.gene.tpm_p50),
            tr('转录本: {*} 行, 非零 {*}').replace('{*}', s.transcript.rows).replace('{*}', s.transcript.nonzero),
            tr('同源组: {*} 个').replace('{*}', s.groups.length), tr('详细图表见“结果与 QC”页')].join('\n');
        }
      }
    ]
  });
}

function initCfgPage() {
  loadTemplates();
  $('cfgForm').addEventListener('input', () => { clearTimeout(genTimer); genTimer = setTimeout(updateGen, 120); });
  $('cfgForm').addEventListener('change', () => { clearTimeout(genTimer); genTimer = setTimeout(updateGen, 120); });
  $('btnExample').addEventListener('click', () => loadCfg(AE_EXAMPLE));
  $('btnClear').addEventListener('click', () => loadCfg(Object.assign({}, AE_DEFAULTS)));
  bindTabs('cfgTabs', 'p-', tab => { if (tab === 'cluster') renderGenRemote(); });

  const saved = LS.get('easyae.cfg');
  if (saved && (saved.project || saved.workDir)) loadCfg(Object.assign({}, AE_DEFAULTS, saved));
  else loadCfg(Object.assign({}, AE_EXAMPLE));

  routeHooks.cfg = () => { if (lastGen && !$('p-cluster').hidden) renderGenRemote(); };
}
