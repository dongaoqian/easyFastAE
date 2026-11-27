/* ===== 结果与 QC 页 ===== */
let lastSummary = null;

function rsClusters() {
  const sel = $('rs_sel');
  const keep = sel.value || state.activeId;
  sel.innerHTML = state.clusters.length
    ? state.clusters.map(c => '<option value="' + esc(c.id) + '">' + clusterOpt(c) + '</option>').join('')
    : '<option value="">' + tr('（还没有连接）') + '</option>';
  if (state.clusters.some(c => c.id === keep)) sel.value = keep;
}
function rsDefaultDir() {
  if (lastGen) return lastGen.paths.outDir;
  return LS.get('easyae.lastDir') || '';
}
function humanBytes(n) {
  if (n == null) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = Number(n);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
}

function rsRenderCards(s) {
  const cards = [
    [tr('基因数'), s.gene.rows.toLocaleString()],
    [tr('检测到的基因'), s.gene.nonzero.toLocaleString()],
    [tr('TPM 中位数'), s.gene.tpm_p50],
    [tr('转录本数'), s.transcript.rows.toLocaleString()],
    [tr('同源组'), s.groups.length]
  ];
  $('rs_cards').innerHTML = cards.map(c =>
    '<div class="card kpi-card"><b>' + esc(String(c[1])) + '</b><span>' + esc(c[0]) + '</span></div>').join('');
}

function rsRenderTables(s) {
  $('rsGroups').innerHTML = s.groups.length
    ? '<table><tr><th>' + tr('组') + '</th><th>' + tr('转录本') + '</th><th>' + tr('Counts 合计') + '</th></tr>' +
      s.groups.map(g => '<tr><td class="mono">' + esc(g.name) + '</td><td>' + g.tx +
        '</td><td>' + (Math.round(g.sum_counts * 100) / 100) + '</td></tr>').join('') + '</table>'
    : '<p class="muted">' + tr('没有 homoeologous_groups 目录（第 1 步还没跑完？）。') + '</p>';
  $('rsFiles').innerHTML = s.files.length
    ? '<table><tr><th>' + tr('文件') + '</th><th>' + tr('大小') + '</th><th></th></tr>' +
      s.files.map(f => '<tr><td class="mono">' + esc(f.name) + '</td><td>' + humanBytes(f.bytes) +
        '</td><td><button type="button" class="btn tiny" data-dl="' + esc(f.name) + '">' + tr('下载') + '</button></td></tr>').join('') +
      '</table><p class="hint">' + tr('映射表行数：trans2gene {*}，trans2trans {*}')
        .replace('{*}', s.mapping.trans2gene_rows).replace('{*}', s.mapping.trans2trans_rows) + '</p>'
    : '<p class="muted">' + tr('5-express 目录里没有文件。') + '</p>';
}

function rsRender(s) {
  lastSummary = s;
  rsRenderCards(s);
  rsRenderTables(s);
  $('rs_histNote').textContent = tr('（{*} 个基因，30 个 bin）').replace('{*}', s.gene.rows);
  $('rs_topNote').textContent = tr('（按 TPM 排序，Top {*}）').replace('{*}', s.gene.top.length);
  aeDrawHistogram($('rsHist'), s.gene.tpm_hist, { height: 240 });
  aeDrawBars($('rsTop'), s.gene.top.map(g => ({ label: g.id, value: g.tpm })), { height: 240, fmt: v => v.toFixed(1) });
}

function rsErr(msg) {
  const el = $('rs_msg');
  el.textContent = msg;
  el.hidden = !msg;
}

async function rsSummary() {
  const cid = $('rs_sel').value;
  const dir = $('rs_dir').value.trim();
  if (!cid) { rsErr(tr('先添加并选择一个服务器连接。')); return; }
  if (!dir) { rsErr(tr('请填写结果目录。')); return; }
  const btn = $('btnSummary');
  btn.disabled = true; rsErr('');
  try {
    const r = await api('POST', '/api/clusters/' + cid + '/summary', { dir });
    LS.set('easyae.lastDir', dir);
    rsRender(r.summary);
  } catch (e) { rsErr(e.message); }
  finally { btn.disabled = false; }
}

async function rsTail() {
  const cid = $('rs_sel').value;
  const dir = $('rs_dir').value.trim().replace(/\/+$/, '');
  if (!cid || !dir) { rsErr(tr('先选择服务器并填写结果目录。')); return; }
  try {
    const r = await api('POST', '/api/clusters/' + cid + '/tail', { path: dir + '/pipeline.log', lines: 120 });
    $('rsLog').hidden = false;
    $('rsLog').textContent = r.output || tr('（空）');
    $('rsLogEmpty').hidden = true;
  } catch (e) { rsErr(e.message); }
}

async function rsDownload(name) {
  const cid = $('rs_sel').value || state.activeId;
  const dir = $('rs_dir').value.trim().replace(/\/+$/, '');
  if (!cid || !dir) { rsErr(tr('先选择服务器并填写结果目录。')); return; }
  rsErr('');
  try {
    const r = await fetch('/api/clusters/' + encodeURIComponent(cid) + '/download?dir=' +
      encodeURIComponent(dir) + '&name=' + encodeURIComponent(name),
      { headers: { 'X-Token': state.token } });
    if (!r.ok) {
      let msg = tr('下载失败');
      try { const j = await r.json(); if (j.error) msg = j.error; } catch (e) {}
      throw new Error(msg);
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) { rsErr(e.message); toast(e.message); }
}

function rsRedraw() {
  if (!lastSummary || !$('v-results') || $('v-results').hidden) return;
  aeDrawHistogram($('rsHist'), lastSummary.gene.tpm_hist, { height: 240 });
  aeDrawBars($('rsTop'), lastSummary.gene.top.map(g => ({ label: g.id, value: g.tpm })), { height: 240, fmt: v => v.toFixed(1) });
}

function initResults() {
  $('btnSummary').addEventListener('click', rsSummary);
  $('rsFiles').addEventListener('click', e => {
    const b = e.target.closest('[data-dl]');
    if (b) rsDownload(b.dataset.dl);
  });
  $('btnTail').addEventListener('click', rsTail);
  $('rs_dir').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); rsSummary(); } });
  routeHooks.results = () => {
    rsClusters();
    if (!$('rs_dir').value.trim()) $('rs_dir').value = rsDefaultDir();
    rsRedraw();          // 切回本页时按当前宽度/主题重画
  };
  if (window.ResizeObserver) {
    new ResizeObserver(rsRedraw).observe($('rsHist').parentElement);
  }
}
