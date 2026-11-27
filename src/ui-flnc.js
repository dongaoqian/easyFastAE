/* ===== 上游流程页（0-ccs / 1-read_segmentation / 2-split_QC / 3-demultiplex / 4-refine） ===== */
/* DOM id 是 fn_xxx, 配置键是不带前缀的 xxx */
const FLNC_FIELDS = ['project', 'workDir', 'envName', 'preCmd', 'sampleName',
  'subreadsBam', 'primerFa', 'refCds', 'segIn', 'qcIn', 'demuxIn', 'flBam',
  'threads', 'memory', 'time', 'scheduler', 'queue',
  'ccsMinPasses', 'ccsMinLength', 'ccsMinSnr', 'ccsMaxLength', 'ccsMinRq', 'ccsUserParams',
  'ccsBin', 'skeraBin', 'limaPath', 'cphasing'];
const flncEl = k => $('fn_' + k);
let lastFlnc = null, flncTimer = null, FLNC_T = null;

function loadFlncTemplates() {
  const tpl = id => { const el = $(id); return el ? el.textContent : ''; };
  FLNC_T = {
    flncCcs: tpl('tpl-flnc-ccs'),
    flncSeg: tpl('tpl-flnc-seg'),
    flncQc: tpl('tpl-flnc-qc'),
    flncDemux: tpl('tpl-flnc-demux'),
    flncRefine: tpl('tpl-flnc-refine'),
    flncDeploy: tpl('tpl-flnc-deploy'),
    env: tpl('tpl-env')
  };
}

function readFlncCfg() {
  const cfg = {};
  FLNC_FIELDS.forEach(k => { const el = flncEl(k); cfg[k] = el ? String(el.value).trim() : ''; });
  cfg.requirePolya = $('fn_requirePolya').checked;
  return cfg;
}
function loadFlncCfg(cfg) {
  FLNC_FIELDS.forEach(k => { const el = flncEl(k); if (el && cfg[k] != null) el.value = cfg[k]; });
  $('fn_requirePolya').checked = cfg.requirePolya !== false;
  updateFlnc();
}
function flncHasErr() { return lastFlnc && lastFlnc.checks.some(c => c.level === 'err'); }

function updateFlnc() {
  const cfg = readFlncCfg();
  lastFlnc = flncGenerate(cfg, FLNC_T);
  LS.set('easyae.flnc', cfg);
  renderFlnc();
}

function renderFlnc() {
  const g = lastFlnc, p = g.paths;
  $('pFlnc-checks').innerHTML = checksHtml(g, '检查清单');
  $('pFlnc-deploy').innerHTML = blk('flnc-deploy', 'deploy_flnc.sh', g.deploy) +
    '<p class="note muted">建目录 → 写环境脚本和 5 个流程脚本 → 检查 ccs/skera/lima/isoseq/pbmm2/bedtools 与输入。<b>不会提交作业</b>。</p>';
  $('pFlnc-ccs').innerHTML = blk('flnc-ccs', 'run_ccs.sh（0-ccs）', g.ccs) +
    '<p class="note muted">subreads → <code>' + esc(p.ccsBam) + '</code>。参数映射到 ccs 6.x 写法；' +
    '如果 BAM 的化学组合不被本机 ccs 支持会明确报错。</p>';
  $('pFlnc-seg').innerHTML = blk('flnc-seg', 'run_read_segmentation.sh（1-read_segmentation）', g.seg) +
    '<p class="note muted">输入 <code>' + esc(p.segIn) + '</code>，skera split 输出 <code>' + esc(p.segBam) + '</code>。</p>';
  $('pFlnc-qc').innerHTML = blk('flnc-qc', 'run_split_QC.sh（2-split_QC）', g.qc) +
    '<p class="note muted">把 <code>' + esc(p.qcIn) + '</code> 比对到参考 CDS，输出 <code>' + esc(p.qcCov) + '</code> ' +
    '和一份文字汇总。上游的两张 QC 图由编译代码生成，这里不复现。</p>';
  $('pFlnc-demux').innerHTML = blk('flnc-demux', 'run_demultiplex.sh（3-demultiplex）', g.demux) +
    '<p class="note muted">输入 <code>' + esc(p.demuxIn) + '</code>，lima 输出按 barcode 对划分，' +
    '脚本挑 reads 最多的一对软链成 <code>' + esc(p.demuxBam) + '</code>。</p>';
  $('pFlnc-refine').innerHTML = blk('flnc-refine', 'run_refine.sh（4-refine）', g.refine) +
    '<p class="note muted">输入 <code>' + esc(p.flBam) + '</code>，输出 <code>' + esc(p.flncBam) + '</code> 和 ' +
    '<code>' + esc(p.flncFa) + '</code> —— 把它填到「流程生成 → FLNC reads FASTA」。</p>';
  ['pFlnc-deploy', 'pFlnc-ccs', 'pFlnc-seg', 'pFlnc-qc', 'pFlnc-demux', 'pFlnc-refine'].forEach(id => i18nRefresh($(id)));
  const pc = $('pFlnc-cluster');
  if (!pc.hidden) { if (pc._refresh) pc._refresh(); else renderFlncRemote(); }
}

function renderFlncRemote() {
  const submit = (script, tag) => async c => fmtExec(await api('POST', '/api/clusters/' + c.id + '/exec',
    { dir: lastFlnc.paths.scriptDir, action: 'submit', script }));
  remotePanel($('pFlnc-cluster'), {
    id: 'fg',
    warn: c => (lastFlnc && c.scheduler !== lastFlnc.cfg.scheduler)
      ? '注意：表单里的调度系统（' + lastFlnc.cfg.scheduler + '）和这个连接（' + c.scheduler + '）不一致。' : '',
    logDir: () => lastFlnc ? lastFlnc.paths.logDir : '',
    steps: [
      {
        title: tr('1. 上传并运行部署脚本'),
        desc: tr('建目录、写环境脚本和 5 个流程脚本、检查软件与输入。不会提交作业。'),
        label: tr('上传并运行'), primary: true,
        check: () => flncHasErr() ? '检查清单里还有错误，请先处理' : '',
        run: async c => {
          const dir = lastFlnc.paths.scriptDir;
          await api('POST', '/api/clusters/' + c.id + '/upload',
            { dir, files: [{ name: 'deploy_flnc.sh', content: lastFlnc.deploy }] });
          return fmtExec(await api('POST', '/api/clusters/' + c.id + '/exec',
            { dir, action: 'bash', script: 'deploy_flnc.sh' }));
        }
      },
      {
        title: tr('2. 提交 0-ccs'),
        desc: tr('sbatch run_ccs.sh。需要 subreads BAM；跑完再提交第 3 步。'),
        label: tr('提交 0-ccs'), arm: true,
        check: () => flncHasErr() ? '检查清单里还有错误，请先处理' : '',
        run: submit(lastFlnc.paths.scripts.ccs)
      },
      {
        title: tr('3. 提交 1-read_segmentation'),
        desc: tr('sbatch run_read_segmentation.sh。默认读 0-ccs 的 ccs.bam。'),
        label: tr('提交 segmentation'), arm: true,
        run: submit(lastFlnc.paths.scripts.seg)
      },
      {
        title: tr('4. 提交 2-split_QC'),
        desc: tr('sbatch run_split_QC.sh。需要参考 CDS；与第 5 步可以并行。'),
        label: tr('提交 split_QC'), arm: true,
        run: submit(lastFlnc.paths.scripts.qc)
      },
      {
        title: tr('5. 提交 3-demultiplex'),
        desc: tr('sbatch run_demultiplex.sh。默认读 1 的 segmented.bam。'),
        label: tr('提交 demultiplex'), arm: true,
        run: submit(lastFlnc.paths.scripts.demux)
      },
      {
        title: tr('6. 提交 4-refine'),
        desc: tr('sbatch run_refine.sh。需要第 5 步的 .fl.bam。'),
        label: tr('提交 refine'), arm: true,
        run: submit(lastFlnc.paths.scripts.refine)
      },
      {
        title: tr('7. 查看作业状态'),
        desc: tr('列出你账号下排队和运行的作业。'),
        label: tr('刷新状态'),
        run: async c => {
          const r = await api('POST', '/api/clusters/' + c.id + '/jobs', {});
          return (r.output || '').trim() || tr('当前没有排队或运行中的作业。');
        }
      }
    ]
  });
}

function initFlncPage() {
  loadFlncTemplates();
  $('flncForm').addEventListener('input', () => { clearTimeout(flncTimer); flncTimer = setTimeout(updateFlnc, 120); });
  $('flncForm').addEventListener('change', () => { clearTimeout(flncTimer); flncTimer = setTimeout(updateFlnc, 120); });
  $('btnFlncExample').addEventListener('click', () => loadFlncCfg(Object.assign({}, FLNC_EXAMPLE)));
  $('btnFlncClear').addEventListener('click', () => loadFlncCfg(Object.assign({}, FLNC_DEFAULTS)));
  bindTabs('flncTabs', 'pFlnc-', tab => { if (tab === 'cluster') renderFlncRemote(); });

  const saved = LS.get('easyae.flnc');
  if (saved && (saved.project || saved.primerFa)) loadFlncCfg(Object.assign({}, FLNC_DEFAULTS, saved));
  else loadFlncCfg(Object.assign({}, FLNC_EXAMPLE));

  routeHooks.flnc = () => { if (lastFlnc && !$('pFlnc-cluster').hidden) renderFlncRemote(); };
}
