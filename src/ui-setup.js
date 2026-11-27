/* ===== 环境与测试页 ===== */
const SETUP_FIELDS = ['workDir', 'alleleHome', 'envName', 'method', 'python', 'envDir', 'threads'];
let SETUP_T = null, lastSetup = null, setupPoll = null;

function setupEl(k) { return $('st_' + k); }

function loadSetupTemplates() {
  const tpl = id => { const el = $(id); return el ? el.textContent : ''; };
  SETUP_T = { install: tpl('tpl-install'), env: tpl('tpl-env'), selftestPy: tpl('tpl-selftest-py') };
}

function readSetupCfg() {
  const cfg = {};
  SETUP_FIELDS.forEach(k => { const el = setupEl(k); cfg[k] = el ? String(el.value).trim() : ''; });
  cfg.recreate = $('st_recreate').checked;
  return cfg;
}
function loadSetupCfg(cfg) {
  SETUP_FIELDS.forEach(k => { const el = setupEl(k); if (el && cfg[k] != null) el.value = cfg[k]; });
  $('st_recreate').checked = cfg.recreate === true;
  updateSetup();
}
function updateSetup() {
  const cfg = readSetupCfg();
  lastSetup = setupGenerate(cfg, SETUP_T);
  LS.set('easyae.setup', cfg);
  renderSetup();
}
function setupHasErr() { return lastSetup && lastSetup.checks.some(c => c.level === 'err'); }

function renderSetup() {
  const box = $('st_checks');
  if (box) box.innerHTML = checksHtml(lastSetup, '检查清单');
}

function renderSetupSel() {
  const sel = $('st_sel');
  const keep = sel.value || state.activeId;
  sel.innerHTML = state.clusters.length
    ? state.clusters.map(c => '<option value="' + esc(c.id) + '">' + clusterOpt(c) + '</option>').join('')
    : '<option value="">' + tr('（还没有连接）') + '</option>';
  if (state.clusters.some(c => c.id === keep)) sel.value = keep;
}

function setupCluster() {
  const id = $('st_sel').value;
  const c = state.clusters.find(x => x.id === id);
  if (!c) { toast(tr('先在“集群连接”里添加一个服务器')); return null; }
  return c;
}

function setupChip(id, text, cls) {
  const el = $(id);
  el.textContent = text;
  el.className = 'chip' + (cls ? ' ' + cls : '');
}

async function setupTail(cluster, path, lines) {
  const r = await api('POST', '/api/clusters/' + cluster.id + '/tail', { path, lines: lines || 200 });
  return r.output || '';
}

/* 轮询日志，直到出现 ">>> DONE" 或超时 */
async function pollLog(cluster, logPath, pre, onTick) {
  const deadline = Date.now() + 45 * 60 * 1000;
  let last = '';
  while (Date.now() < deadline) {
    try {
      last = await setupTail(cluster, logPath, 300);
      if (pre) pre.hidden = false;
      if (pre) { pre.textContent = last; pre.scrollTop = pre.scrollHeight; }
      if (onTick) onTick(last);
      if (/>>> DONE/.test(last)) return last;
    } catch (e) {
      if (/文件不存在/.test(e.message)) { /* 还没创建 */ }
      else if (onTick) onTick(tr('（读取日志失败：{*}）').replace('{*}', e.message));
    }
    await new Promise(res => setTimeout(res, 3000));
  }
  return last;
}

async function runInstall() {
  const c = setupCluster(); if (!c) return;
  updateSetup();
  if (setupHasErr()) { toast(tr('检查清单里还有错误，请先处理')); return; }
  if (!state.backend) { toast(tr('需要运行 easyFastAE 程序')); return; }
  const g = lastSetup, p = g.paths;
  const btn = $('st_install'); btn.disabled = true;
  setupChip('st_instChip', tr('安装中…'), 'on');
  $('st_installLog').hidden = false;
  $('st_installLog').textContent = tr('正在上传安装脚本…');
  try {
    await api('POST', '/api/clusters/' + c.id + '/upload',
      { dir: p.dir, files: [{ name: 'install.sh', content: g.install }] });
    const r = await api('POST', '/api/clusters/' + c.id + '/exec',
      { dir: p.dir, action: 'bash_bg', script: 'install.sh' });
    setupChip('st_instChip', tr('安装中…'), 'on');
    const log = await pollLog(c, p.installLog, $('st_installLog'), t => {
      if (/>>> DONE OK/.test(t)) setupChip('st_instChip', tr('安装完成'), 'on');
    });
    if (/> > DONE OK/.test(log) || />>> DONE OK/.test(log)) setupChip('st_instChip', tr('安装完成'), 'on');
    else setupChip('st_instChip', tr('失败/需查看日志'), '');
  } catch (e) {
    $('st_installLog').textContent += '\n' + tr('失败：{*}').replace('{*}', e.message);
    setupChip('st_instChip', tr('失败'), '');
    toast(e.message);
  } finally { btn.disabled = false; }
}

function renderResult(res) {
  const rows = (res.steps || []).map(s =>
    '<tr><td class="mono">' + esc(s.name) + '</td><td>' + s.rows + '</td><td>' +
    (s.ok ? '<span class="pill ok">' + tr('正常') + '</span>' : '<span class="pill err">' + tr('缺失') + '</span>') + '</td></tr>').join('');
  $('st_result').innerHTML =
    '<div class="callout" style="margin-top:14px">' +
    (res.ok ? '<b>' + tr('自检通过。') + '</b>' + tr('四张表都有数据，环境可以用来跑 5-express。') :
      '<b>' + tr('自检未通过。') + '</b>' + esc(res.error || tr('请查看日志'))) +
    '</div>' +
    '<div class="table-wrap"><table><tr><th>' + tr('输出表') + '</th><th>' + tr('行数') + '</th><th>' + tr('状态') + '</th></tr>' + rows + '</table></div>' +
    (res.data_dir ? '<p class="hint">' + tr('测试数据在 <code>{*}</code>').replace('{*}', esc(res.data_dir)) + '</p>' : '');
}

async function runSelftest() {
  const c = setupCluster(); if (!c) return;
  updateSetup();
  if (setupHasErr()) { toast(tr('检查清单里还有错误，请先处理')); return; }
  const g = lastSetup, p = g.paths;
  const btn = $('st_selftest'); btn.disabled = true;
  setupChip('st_testChip', tr('运行中…'), 'on');
  $('st_result').innerHTML = '';
  $('st_testLog').hidden = false;
  $('st_testLog').textContent = tr('正在上传测试脚本…');
  try {
    await api('POST', '/api/clusters/' + c.id + '/upload', {
      dir: p.dir,
      files: [
        { name: 'selftest.py', content: g.selftestPy },
        { name: 'easyae_env.sh', content: g.env },
        { name: 'selftest.sh', content: g.selftest }
      ]
    });
    await api('POST', '/api/clusters/' + c.id + '/exec',
      { dir: p.dir, action: 'bash_bg', script: 'selftest.sh' });
    const log = await pollLog(c, p.selftestLog, $('st_testLog'));
    const m = log.match(/SELFTEST_JSON (\{[\s\S]*\})/);
    if (m) {
      let res = null;
      try { res = JSON.parse(m[1]); } catch (e) { res = null; }
      if (res) {
        renderResult(res);
        setupChip('st_testChip', tr(res.ok ? '自检通过' : '未通过'), res.ok ? 'on' : '');
      } else { setupChip('st_testChip', tr('结果解析失败'), ''); }
    } else {
      setupChip('st_testChip', tr('没有拿到结果'), '');
      $('st_result').innerHTML = '<div class="callout" style="margin-top:14px"><b>' + tr('没有拿到自检结果。') + '</b>' + tr('看下面的日志。') + '</div>';
    }
  } catch (e) {
    $('st_testLog').textContent += '\n' + tr('失败：{*}').replace('{*}', e.message);
    setupChip('st_testChip', tr('失败'), '');
    toast(e.message);
  } finally { btn.disabled = false; }
}

function previewInstall() {
  updateSetup();
  const w = window.open('', '_blank');
  if (!w) { toast(tr('浏览器拦截了弹窗')); return; }
  w.document.write('<pre style="white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace;padding:16px">' +
    lastSetup.install.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</pre>');
  w.document.title = 'install.sh';
}

function initSetupPage() {
  loadSetupTemplates();
  ['st_workDir', 'st_alleleHome', 'st_envName', 'st_python', 'st_envDir', 'st_threads'].forEach(id => {
    const el = $(id);
    el.addEventListener('input', () => { clearTimeout(setupPoll); setupPoll = setTimeout(updateSetup, 120); });
  });
  $('st_method').addEventListener('change', updateSetup);
  $('st_recreate').addEventListener('change', updateSetup);
  $('st_install').addEventListener('click', runInstall);
  $('st_installPreview').addEventListener('click', previewInstall);
  $('st_selftest').addEventListener('click', runSelftest);

  const saved = LS.get('easyae.setup');
  loadSetupCfg(Object.assign({}, SETUP_DEFAULTS, saved || {}));
  $('st_sel').addEventListener('change', () => { state.activeId = $('st_sel').value; LS.set('easyae.active', state.activeId); });
  routeHooks.setup = () => { renderSetupSel(); renderSetup(); };
}
