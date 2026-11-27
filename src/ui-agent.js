/* ===== AI 助手: 只调用固定动作; AI 只产出经后端白名单校验的表单字段 ===== */
const ag = { busy: false, stop: false, wake: null, pollMs: 30000 };
const AG_LABEL = {
  project: '项目名', workDir: '工作目录', alleleHome: '安装目录', envName: 'conda 环境',
  refGtf: '参考 GTF', refTranscript: '参考转录本', refCds: '参考 CDS', refGenome: '参考基因组',
  flncFa: 'FLNC reads', delimiter: '分隔符', threads: '线程数', sampling: '抽样比例',
  mmseqs: 'mmseqs 路径', rScriptPath: 'R 脚本目录', scheduler: '调度系统', queue: '队列',
  memory: '内存(GB)', time: '时限', preCmd: '额外环境命令', sampleName: '样本名'
};
const AG_SEP = () => (LANG === 'en' ? ', ' : '、');
const agCluster = () => state.clusters.find(c => c.id === $('ag_sel').value);
const agSleep = ms => new Promise(res => { const t = setTimeout(res, ms); ag.wake = () => { clearTimeout(t); res(); }; });

function agItem(cls, html) {
  const e = $('ag_empty'); if (e) e.remove();
  const d = document.createElement('div');
  d.className = 'ag-item ' + cls; d.innerHTML = html;
  i18nRefresh(d);
  $('ag_log').appendChild(d); d.scrollIntoView({ block: 'nearest' });
  return d;
}
const agNote = (title, html) => agItem('', '<div class="ag-h"><b>' + esc(title) + '</b></div>' + (html ? '<p>' + html + '</p>' : ''));
const agErr = (title, msg) => agItem('err', '<div class="ag-h"><span class="pill err">出错</span><b>' + esc(title) + '</b></div><p>' + esc(msg) + '</p>');
function agStep(title) {
  const d = agItem('', '<div class="ag-h"><span class="pill warn">进行中</span><b>' + esc(title) + '</b></div><pre class="rlog" hidden></pre>');
  const pill = d.querySelector('.pill'), pre = d.querySelector('pre');
  return {
    log(t) { pre.hidden = false; pre.textContent = tr(String(t)); pre.scrollTop = pre.scrollHeight; },
    ok(t) { pill.className = 'pill ok'; pill.textContent = tr('完成'); if (t != null) this.log(t); },
    fail(t) { pill.className = 'pill err'; pill.textContent = tr('失败'); d.classList.add('err'); if (t != null) this.log(t); },
    skip(t) { pill.className = 'pill'; pill.textContent = tr('已跳过'); if (t != null) this.log(t); }
  };
}
function agAsk(title, html, okLabel) {
  return new Promise(res => {
    const d = agItem('ask', '<div class="ag-h"><span class="pill warn">等你批准</span><b>' + esc(title) + '</b></div>' + html +
      '<div class="ag-btns"><button type="button" class="btn primary" data-a="1">' + esc(okLabel || '批准') +
      '</button><button type="button" class="btn" data-a="0">不做了</button></div>');
    const done = v => {
      d.querySelectorAll('button').forEach(b => { b.disabled = true; });
      d.classList.remove('ask');
      d.querySelector('.pill').className = 'pill ' + (v ? 'ok' : '');
      d.querySelector('.pill').textContent = v ? tr('已批准') : tr('已拒绝');
      ag.wake = null; res(v);
    };
    d.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a === '1'); });
    ag.wake = () => done(false);
  });
}
function agBegin() {
  if (!state.backend) { toast(tr('需要运行 easyFastAE 程序')); return null; }
  if (ag.busy) { toast(tr('已有任务在进行，请先等它结束或点“停止”')); return null; }
  ag.busy = true; ag.stop = false;
  $('ag_stop').hidden = false;
  ['ag_fill', 'ag_env', 'ag_diag', 'ag_auto'].forEach(i => { $(i).disabled = true; });
  return true;
}
function agEnd() {
  ag.busy = false; ag.wake = null; $('ag_stop').hidden = true;
  ['ag_fill', 'ag_env', 'ag_diag', 'ag_auto'].forEach(i => { $(i).disabled = false; });
}
const agNeedAi = () => { if (!state.ai.has_key) { agErr('还没有配置 DeepSeek', '请先到“AI 设置”保存 API Key。'); return false; } return true; };
function agNeedCluster() {
  const c = agCluster();
  if (!c) { agErr('没有服务器连接', '请先到“集群连接”添加并测试一个连接。'); return null; }
  if (!c.workdir) { agErr('连接里没有工作路径', '请编辑这个连接，填写工作路径（脚本只会在它之内读写）。'); return null; }
  return c;
}
const agCfgForAi = () => { const c = readCfg(); delete c.preCmd; return c; };
function agCheckNote() {
  const errs = lastGen.checks.filter(c => c.level === 'err');
  if (errs.length) {
    agItem('err', '<div class="ag-h"><span class="pill err">还差 ' + errs.length + ' 项</span><b>表单检查未通过</b></div><ul>' +
      errs.slice(0, 6).map(c => '<li>' + esc(c.msg) + '</li>').join('') +
      '</ul><p><a href="#cfg">到“流程生成”页补充</a></p>');
  } else agNote('表单检查通过', '可以继续部署了。');
}

/* ---- ① 一句话填表 ---- */
async function agFill() {
  const text = $('ag_text').value.trim();
  if (!text) { toast(tr('先写一句话描述')); return; }
  if (!agBegin()) return;
  try {
    if (!agNeedAi()) return;
    const st = agStep('让 DeepSeek 把描述转成表单字段');
    let r;
    try { r = await api('POST', '/api/agent/fill', { text, current: agCfgForAi(), lang: LANG }); }
    catch (e) { st.fail(e.message); return; }
    st.ok();
    const keys = Object.keys(r.patch), cur = readCfg();
    if (!keys.length) {
      agNote('没有可以填写的内容', esc(r.notes || '') + (r.missing.length ? ('还缺：' + esc(r.missing.join(AG_SEP()))) : ''));
      return;
    }
    const rows = keys.map(k => '<tr><td>' + esc(AG_LABEL[k] || k) + '</td><td class="mono">' +
      esc(String(cur[k] || '—')) + '</td><td class="mono">' + esc(String(r.patch[k])) + '</td></tr>').join('');
    const ok = await agAsk('应用到“流程生成”表单？',
      (r.notes ? '<p>' + esc(r.notes) + '</p>' : '') +
      '<table class="ag-diff"><tr><th>字段</th><th>现在</th><th>改成</th></tr>' + rows + '</table>' +
      (r.missing.length ? '<p>还缺：' + esc(r.missing.join(AG_SEP())) + '。请到表单里补充。</p>' : ''), '应用');
    if (!ok) return;
    loadCfg(Object.assign(readCfg(), r.patch));
    agNote('已填入表单', '改了 ' + keys.length + ' 项。'); agCheckNote();
  } finally { agEnd(); }
}

/* ---- ② 检查环境 (不安装: 本工具包就是源码目录) ---- */
function agCheckScript(c) {
  return ['#!/usr/bin/env bash',
    'H="' + c.allele_home.replace(/"/g, '') + '"',
    // 非登录 shell 的 PATH 通常没有 conda/micromamba (只在 .bashrc 里初始化), 这里补常见目录
    'export PATH="$PATH:$HOME/.local/share/mamba/bin:$HOME/micromamba/bin:$HOME/miniforge3/bin:$HOME/miniconda3/bin:$HOME/anaconda3/bin:$HOME/.local/bin:$HOME/software/bin:/opt/gridview/slurm/bin"',
    'export MAMBA_ROOT_PREFIX="${MAMBA_ROOT_PREFIX:-$HOME/.local/share/mamba}"',
    '[ -f "$H/scripts/run.py" ] && echo "AE_PRESENT" || echo "AE_MISSING"',
    'for t in git make gcc micromamba mamba conda; do if command -v "$t" >/dev/null 2>&1; then echo "HAVE $t"; else echo "MISSING $t"; fi; done',
    'for t in micromamba mamba conda; do',
    '  command -v "$t" >/dev/null 2>&1 || continue',
    // 没设 MAMBA_ROOT_PREFIX 时 Name 列是空的, 只能按 .../envs/<名字> 匹配
    '  p="$("$t" env list 2>/dev/null | awk -v e="' + (c.env_name || '').replace(/"/g, '') + '" \'{x=$NF;n=split(x,a,"/"); if(n>=2 && a[n]==e && a[n-1]=="envs"){print x; exit}}\' | head -n 1)"',
    '  if [ -n "$p" ] && [ -d "$p/bin" ]; then',
    '    echo "ENV_PATH $p"',
    '    "$p/bin/python" -c "import pandas,numpy,pysam;print(\'PY_OK\')" 2>&1 | tail -n 2',
    '    "$p/bin/Rscript" -e "suppressPackageStartupMessages(library(GenomicFeatures));cat(\'R_OK\\n\')" 2>&1 | tail -n 2',
    '    for b in mmseqs minimap2 samtools bedtools; do if [ -x "$p/bin/$b" ]; then echo "BIN $b"; else echo "NOBIN $b"; fi; done',
    '    break',
    '  fi',
    'done'].join('\n') + '\n';
}
async function agEnvCheck(c) {
  if (!c.allele_home) { agErr('连接里没有安装目录', '请编辑连接，填写 Allele-Express 目录。'); return false; }
  const st = agStep('检查安装目录、conda 环境和依赖');
  const dir = lastGen ? lastGen.paths.scriptDir : c.workdir + '/easyae_setup';
  let out;
  try {
    await api('POST', '/api/clusters/' + c.id + '/upload',
      { dir, files: [{ name: 'check_env.sh', content: agCheckScript(c) }] });
    out = (await api('POST', '/api/clusters/' + c.id + '/exec', { dir, action: 'bash', script: 'check_env.sh' })).output;
  } catch (e) { st.fail(e.message); return false; }
  st.log(out.trim());
  const bad = [];
  if (/AE_MISSING/.test(out)) bad.push('安装目录里没有 scripts/run.py');
  if (!/AE_PRESENT/.test(out) && !/AE_MISSING/.test(out)) bad.push('检查脚本没有输出 AE_PRESENT/AE_MISSING');
  if (!/BIN mmseqs/.test(out)) bad.push('环境里没有 mmseqs');
  if (!/PY_OK/.test(out)) bad.push('python 缺少 pandas/numpy/pysam');
  if (!/R_OK/.test(out)) bad.push('R 缺少 GenomicFeatures');
  if (!/ENV_PATH/.test(out)) bad.push('没有找到填写的 conda 环境');
  if (bad.length) {
    st.fail();
    agItem('err', '<div class="ag-h"><span class="pill err">缺 ' + bad.length + ' 项</span><b>环境检查没过</b></div><ul>' +
      bad.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul><p>可以照着“流程生成 → 环境安装”页里的命令补齐。' +
      '<a href="#cfg">去那一页</a></p>');
  } else st.ok('安装目录、环境、python 包、R 包、外部命令都找到了。');
  return bad.length === 0;
}
async function agEnv() {
  if (!agBegin()) return;
  try { const c = agNeedCluster(); if (c) await agEnvCheck(c); } finally { agEnd(); }
}

/* ---- ③ 诊断 ---- */
function agMergePatch(fixes) {
  const p = {};
  fixes.forEach(f => Object.keys(f.patch || {}).forEach(k => { if (!(k in p)) p[k] = f.patch[k]; }));
  return p;
}
function agDiffRows(patch) {
  const cur = readCfg();
  return Object.keys(patch).map(k => '<tr><td>' + esc(AG_LABEL[k] || k) + '</td><td class="mono">' +
    esc(String(cur[k] || '—')) + '</td><td class="mono">' + esc(String(patch[k])) + '</td></tr>').join('');
}
async function agDiagnose(c, kind, text) {
  if (!state.ai.has_key) { agNote('没有配置 DeepSeek，无法自动诊断', '可以在“集群连接”的文件浏览里看日志。'); return null; }
  const st = agStep('读取最近的日志并请 DeepSeek 分析');
  let r;
  try {
    r = await api('POST', '/api/agent/diagnose', {
      cluster: c.id, dir: (lastGen ? lastGen.paths.projectDir : c.workdir), kind, text: text || '',
      cfg: agCfgForAi(), lang: LANG
    });
  } catch (e) { st.fail(e.message); return null; }
  st.ok(r.logs.length ? ('分析了这些日志：\n' + r.logs.join('\n')) : '没有找到日志文件，只分析了上一步的输出。');
  const patch = agMergePatch(r.fixes);
  agItem(r.severity === 'error' ? 'err' : '',
    '<div class="ag-h"><span class="pill ' + (r.severity === 'ok' ? 'ok' : r.severity === 'error' ? 'err' : 'warn') + '">' +
    ({ ok: '正常', warn: '注意', error: '有问题' })[r.severity] + '</span><b>诊断结果</b></div>' +
    '<p>' + esc(r.summary) + '</p>' + (r.cause ? '<p><b>可能原因：</b>' + esc(r.cause) + '</p>' : '') +
    (r.fixes.length ? '<ul>' + r.fixes.map(f => '<li>' + esc(f.text) + '</li>').join('') + '</ul>' : '') +
    '<p class="muted">以上是 AI 的判断，可能有误，请结合日志核对。</p>');
  return { severity: r.severity, fixes: r.fixes, retry: r.retry, patch };
}
async function agDiagBtn() {
  if (!agBegin()) return;
  try {
    const c = agNeedCluster(); if (!c || !agNeedAi()) return;
    if (!lastGen || !lastGen.cfg.project) { agErr('先填写项目', '项目名和工作目录是找日志的依据。'); return; }
    const d = await agDiagnose(c, 'run', '');
    if (d && Object.keys(d.patch).length &&
      await agAsk('把建议的参数改动应用到表单？',
        '<table class="ag-diff"><tr><th>字段</th><th>现在</th><th>改成</th></tr>' + agDiffRows(d.patch) +
        '</table><p>只改表单，不会重新提交。</p>', '应用')) {
      loadCfg(Object.assign(readCfg(), d.patch));
      agNote('已应用', '表单已更新。');
    }
  } finally { agEnd(); }
}

/* ---- ④ 端到端 ---- */
const agIds = out => {
  const s = new Set();
  String(out).split('\n').forEach(l => {
    let m = l.match(/(?:作业号|Job ID):\s*(\d+)/) || l.match(/Submitted batch job (\d+)/) ||
      l.match(/Your job (\d+)/) || l.match(/^(\d+)(?:\.\S+)?\s*$/);
    if (m) s.add(m[1]);
  });
  return s;
};
function agMyRows(out, ids) {
  return String(out).split('\n').filter(l => {
    const t = l.trim(); if (!t) return false;
    const id = t.split(/[\s|]+/)[0].replace(/[._\[].*$/, '');
    return ids.size ? ids.has(id) : /^\d+/.test(t);
  });
}
async function agDeploy(c) {
  const dir = lastGen.paths.scriptDir, st = agStep('上传并运行 deploy_alleleexpress.sh');
  try {
    await api('POST', '/api/clusters/' + c.id + '/upload',
      { dir, files: [{ name: 'deploy_alleleexpress.sh', content: lastGen.deploy }] });
    const r = await api('POST', '/api/clusters/' + c.id + '/exec',
      { dir, action: 'bash', script: 'deploy_alleleexpress.sh' });
    if (r.exit_code === 0) { st.ok(fmtExec(r)); return { ok: true }; }
    st.fail(fmtExec(r)); return { ok: false, text: r.output };
  } catch (e) { st.fail(e.message); return { ok: false, text: e.message }; }
}
async function agSubmit(c) {
  const dir = lastGen.paths.scriptDir, st = agStep('提交作业 (submit.sh --go)');
  try {
    const r = await api('POST', '/api/clusters/' + c.id + '/exec',
      { dir, action: 'bash', script: 'submit.sh', args: ['--go'] });
    if (r.exit_code === 0) { st.ok(fmtExec(r)); return { ok: true, ids: agIds(r.output) }; }
    st.fail(fmtExec(r)); return { ok: false, text: r.output };
  } catch (e) { st.fail(e.message); return { ok: false, text: e.message }; }
}
const AG_NOT_RESULT = /\.(sh|sbatch|job|pbs|qsub|err|out|log)$/;
async function agHasResult(c, dir) {
  try {
    const r = await api('POST', '/api/clusters/' + c.id + '/ls', { path: dir });
    return r.entries.filter(e => e.type === 'file' && !AG_NOT_RESULT.test(e.name) && e.size > 0).map(e => e.name);
  } catch (e) { return []; }
}
async function agMonitor(c, ids, resultDir, label) {
  const st = agStep('监控作业：' + label + '（每 ' + Math.max(1, Math.round(ag.pollMs / 1000)) + ' 秒查一次）');
  let gone = 0, n = 0;
  if (!ids.size) st.log('没能从提交输出里读到作业号，改为监控你账号下的全部作业。');
  while (!ag.stop) {
    let out = '';
    try { out = (await api('POST', '/api/clusters/' + c.id + '/jobs', {})).output || ''; }
    catch (e) { st.log('查询失败：' + e.message + '，稍后重试'); await agSleep(ag.pollMs); continue; }
    const mine = agMyRows(out, ids); n++;
    st.log('第 ' + n + ' 次查看，' + new Date().toLocaleTimeString() + '\n' + (mine.length ? mine.join('\n') : tr('队列里没有相关作业')));
    if (mine.some(l => /DependencyNeverSatisfied/.test(l))) {
      st.fail(); return { state: 'failed', text: '有作业因为前一步失败而无法开始：\n' + mine.join('\n') };
    }
    gone = mine.length ? 0 : gone + 1;
    if (gone >= 2) {
      const files = await agHasResult(c, resultDir);
      if (files.length) { st.ok('作业已结束，在 ' + resultDir + ' 里找到：' + files.slice(0, 6).join(AG_SEP())); return { state: 'done' }; }
      st.fail(); return { state: 'failed', text: '作业已结束，但 ' + resultDir + ' 里没有结果文件。' };
    }
    await agSleep(ag.pollMs);
  }
  st.skip('已停止监控。作业仍在服务器上运行，可到“集群连接”页查看。');
  return { state: 'stopped' };
}

async function agAuto() {
  if (!agBegin()) return;
  try {
    const c = agNeedCluster(); if (!c) return;
    updateGen();
    if (cfgHasErr()) { agCheckNote(); return; }
    agNote('计划', '① 检查环境 → ② 部署（需批准）→ ③ 提交（需批准）→ ④ 监控 → 失败时诊断并提议修正（需批准，最多 2 次）→ ⑤ 读取结果摘要。');
    const envOk = await agEnvCheck(c);
    if (!envOk && !await agAsk('环境检查没全过，仍然继续部署？', '<p>缺的东西可能会让作业在计算节点上失败。</p>', '仍然继续')) return;
    if (ag.stop) return;

    for (let attempt = 0; ; attempt++) {
      if (cfgHasErr()) { agCheckNote(); return; }
      if (!await agAsk(attempt ? '修正后重新部署' : '部署项目',
        '<p>把 <code>deploy_alleleexpress.sh</code> 上传到 <code>' + esc(lastGen.paths.scriptDir) +
        '</code> 并运行：建目录、写 config.ini、检查软件和数据。<b>不会提交作业。</b></p>', '批准部署')) return;
      let fail = null;
      const d = await agDeploy(c);
      if (!d.ok) fail = d.text;
      let ids = new Set();
      if (!fail) {
        if (!await agAsk('提交作业',
          '<p>运行 <code>submit.sh --go</code>，用 ' + esc(lastGen.cfg.scheduler) +
          ' 提交主流程。' + (attempt ? '会重新运行整个流程（第 1 步有 .ok 标记时会复用预比对）。' : '') + '</p>', '批准提交')) return;
        const s = await agSubmit(c);
        if (!s.ok) fail = s.text; else ids = s.ids;
      }
      if (!fail) {
        const m = await agMonitor(c, ids, lastGen.paths.outDir, '主流程');
        if (m.state === 'done') break;
        if (m.state === 'stopped') return;
        fail = m.text;
      }
      const dg = await agDiagnose(c, 'run', fail);
      if (!dg) return;
      if (attempt >= 2) { agNote('已自动重试 2 次仍未成功', '请根据上面的诊断手动处理。'); return; }
      if (!Object.keys(dg.patch).length) {
        agNote('没有可以自动应用的修改', '需要你按建议处理（比如核对路径、环境），处理好后再点一次“一键跑完整流程”。');
        return;
      }
      if (!await agAsk('应用修正并重试（第 ' + (attempt + 1) + '/2 次）',
        '<table class="ag-diff"><tr><th>字段</th><th>现在</th><th>改成</th></tr>' + agDiffRows(dg.patch) + '</table>',
        '应用并重试')) return;
      loadCfg(Object.assign(readCfg(), dg.patch));
      if (cfgHasErr()) { agCheckNote(); return; }
    }
    agNote('主流程已完成');
    try {
      const r = await api('POST', '/api/clusters/' + c.id + '/summary', { dir: lastGen.paths.outDir });
      const s = r.summary;
      agNote('结果摘要', '基因 ' + s.gene.rows + ' 行（非零 ' + s.gene.nonzero + '，TPM 中位数 ' + s.gene.tpm_p50 +
        '），转录本 ' + s.transcript.rows + ' 行，同源组 ' + s.groups.length + ' 个。' +
        '<a href="#results">到“结果与 QC”页画图</a>。');
      if (!s.ok_flag) agItem('err', '<div class="ag-h"><span class="pill warn">注意</span><b>没有 homoeologous_groups.ok</b></div>' +
        '<p>结果可能是从旧缓存里合并出来的，确认一下第 1 步是否真的跑过。</p>');
    } catch (e) { agNote('读取摘要失败', esc(e.message)); }
  } finally { agEnd(); }
}

function renderAgSel() {
  const sel = $('ag_sel'), keep = sel.value || state.activeId;
  sel.innerHTML = state.clusters.length
    ? state.clusters.map(c => '<option value="' + esc(c.id) + '">' + clusterOpt(c) + '</option>').join('')
    : '<option value="">' + tr('（还没有连接）') + '</option>';
  if (state.clusters.some(c => c.id === keep)) sel.value = keep;
}
function initAgent() {
  const pm = Number(LS.get('easyae.pollMs'));
  if (pm >= 200) ag.pollMs = pm;
  routeHooks.assistant = () => { $('agStatic').hidden = state.backend; renderAgSel(); updateGen(); };
  $('ag_sel').addEventListener('change', () => { state.activeId = $('ag_sel').value; LS.set('easyae.active', state.activeId); });
  $('ag_fill').addEventListener('click', agFill);
  $('ag_env').addEventListener('click', agEnv);
  $('ag_diag').addEventListener('click', agDiagBtn);
  $('ag_auto').addEventListener('click', agAuto);
  $('ag_stop').addEventListener('click', () => { ag.stop = true; if (ag.wake) ag.wake(); });
  $('ag_clear').addEventListener('click', () => {
    if (ag.busy) { toast('任务进行中，不能清空'); return; }
    $('ag_log').innerHTML = '<p class="muted" id="ag_empty">' + tr('还没有任务。左边选一个开始。') + '</p>';
  });
}
