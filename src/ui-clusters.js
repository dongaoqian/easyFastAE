/* ===== 集群连接 ===== */
const SCHED_NAME = { slurm: 'SLURM', sge: 'SGE', pbs: 'PBS', local: '直接运行' };
const LIST_SEP = () => (LANG === 'en' ? ', ' : '、');
let editingId = null, testResults = {};

async function loadClusters() {
  $('clustersStatic').hidden = state.backend;
  $('btnAddCluster').disabled = !state.backend;
  if (state.backend) {
    try { state.clusters = (await api('GET', '/api/clusters')).clusters; } catch (e) { toast(e.message); }
  }
  renderClusters();
}

function renderClusters() {
  const box = $('clusterList');
  if (!state.backend) { box.innerHTML = ''; return; }
  if (!state.clusters.length) {
    box.innerHTML = '<div class="card"><p class="muted">' + tr('还没有保存的连接。点右上角“添加连接”，填上服务器地址和账号。') + '</p></div>';
    return;
  }
  const unset = tr('未设置');
  box.innerHTML = state.clusters.map(c => {
    const authTxt = c.auth === 'password'
      ? (c.has_password ? tr('密码 · 已保存') : tr('密码 · 未保存'))
      : (c.has_key ? tr('私钥 · 已保存') : tr('私钥 · 未保存'));
    const r = testResults[c.id];
    return '<article class="card cl-card" data-id="' + esc(c.id) + '">' +
      '<div class="cl-top"><h2>' + esc(c.name) + '</h2><span>' +
      (c.id === state.activeId ? '<span class="chip on">' + tr('当前') + '</span> ' : '') +
      '<span class="chip">' + esc(tr(SCHED_NAME[c.scheduler] || c.scheduler)) + '</span></span></div>' +
      '<p class="mono muted">' + esc(c.username) + '@' + esc(c.host) + ':' + c.port + '</p>' +
      '<div class="kv"><div><span class="lab">' + tr('工作路径') + '</span><span>' + esc(c.workdir || unset) + '</span></div>' +
      '<div><span class="lab">' + tr('队列') + '</span><span>' + esc(c.queue || unset) + '</span></div>' +
      '<div><span class="lab">' + tr('认证') + '</span><span>' + esc(authTxt) + '</span></div>' +
      '<div><span class="lab">' + tr('环境') + '</span><span>' + esc(c.env_name || unset) + '</span></div></div>' +
      (c.host_fp ? '<p class="hint mono">' + tr('指纹 {*}').replace('{*}', esc(c.host_fp)) + '</p>'
        : '<p class="hint">' + tr('还没有记录服务器指纹，第一次测试连接时会自动记录。') + '</p>') +
      '<div class="cl-res" ' + (r ? '' : 'hidden') + ' id="res_' + esc(c.id) + '">' + (r || '') + '</div>' +
      '<div class="cl-actions"><button type="button" class="btn" data-a="test">' + tr('测试连接') + '</button>' +
      '<button type="button" class="btn" data-a="use">' + tr('设为当前') + '</button>' +
      '<button type="button" class="btn" data-a="edit">' + tr('编辑') + '</button>' +
      '<button type="button" class="btn danger" data-a="del">' + tr('删除') + '</button></div></article>';
  }).join('');
}

function testHtml(r) {
  const row = (lvl, t) => '<div class="chk"><span class="pill ' + lvl + '">' +
    ({ ok: tr('正常'), warn: tr('注意'), err: tr('错误') })[lvl] + '</span><span>' + esc(t) + '</span></div>';
  let h = row('ok', tr('登录成功：{*}').replace('{*}', r.login));
  h += r.fingerprint_new ? row('ok', tr('已记录服务器指纹 {*}，以后指纹变化会拒绝连接').replace('{*}', r.fingerprint))
    : row('ok', tr('服务器指纹与上次一致'));
  const sf = { slurm: tr('SLURM（sbatch）'), qsub: tr('SGE 或 PBS（qsub）'), none: tr('没有检测到调度系统') }[r.scheduler_found];
  h += row(r.scheduler_found === 'none' ? 'warn' : 'ok', tr('调度系统：{*}').replace('{*}', sf));
  if (r.queues && r.queues.length) {
    h += row(r.queue_exists === false ? 'warn' : 'ok',
      tr('可用队列：{*}').replace('{*}', r.queues.join(LIST_SEP())) +
      (r.queue_exists === false ? tr('（你填的队列不在其中）') : ''));
  }
  if ('workdir_exists' in r) h += row(r.workdir_exists ? 'ok' : 'warn', r.workdir_exists ? tr('工作路径存在') : tr('工作路径不存在，部署时会自动创建'));
  if ('allele_found' in r) h += row(r.allele_found ? 'ok' : 'err', r.allele_found ? tr('找到了 scripts/run.py') : tr('没找到 scripts/run.py，安装目录可能填错'));
  if ('rscripts_found' in r) h += row(r.rscripts_found ? 'ok' : 'warn', r.rscripts_found ? tr('找到了 scripts/gene_len.R') : tr('没找到 scripts/gene_len.R'));
  if (r.managers) {
    h += row(r.managers.length ? 'ok' : 'warn', r.managers.length ? (tr('环境管理器：{*}').replace('{*}', r.managers.join(LIST_SEP()))) : tr('没有找到 micromamba / mamba / conda'));
    if ('env_found' in r) h += row(r.env_found ? 'ok' : 'warn', r.env_found ? tr('环境已存在') : tr('指定的 conda 环境不在这台机器上'));
  }
  return h;
}

function openClusterForm(c) {
  editingId = c ? c.id : null;
  $('cmTitle').textContent = c ? tr('编辑连接') : tr('添加连接');
  $('cf_name').value = c ? c.name : '';
  $('cf_host').value = c ? c.host : '';
  $('cf_port').value = c ? c.port : 22;
  $('cf_user').value = c ? c.username : '';
  $('cf_auth').value = c ? c.auth : 'password';
  $('cf_scheduler').value = c ? c.scheduler : 'slurm';
  $('cf_workdir').value = c ? c.workdir : '';
  $('cf_queue').value = c ? c.queue : '';
  $('cf_home').value = c ? c.allele_home : '';
  $('cf_env').value = c ? (c.env_name || '') : '';
  $('cf_password').value = ''; $('cf_key').value = ''; $('cf_pass').value = '';
  $('cf_reset').checked = false;
  $('cf_pwHint').textContent = c && c.has_password ? tr('已保存密码，留空表示不修改。') : '';
  $('cf_keyHint').textContent = c && c.has_key ? tr('已保存私钥，留空表示不修改。') : '';
  $('cf_resetBox').hidden = !c;
  $('cf_err').hidden = true;
  syncAuth();
  openModal('clusterModal');
}
function syncAuth() {
  const k = $('cf_auth').value === 'key';
  $('cf_pwBox').hidden = k; $('cf_keyBox').hidden = !k;
}

async function submitCluster() {
  const body = {
    name: $('cf_name').value.trim(), host: $('cf_host').value.trim(),
    port: Number($('cf_port').value) || 22, username: $('cf_user').value.trim(),
    auth: $('cf_auth').value, scheduler: $('cf_scheduler').value,
    queue: $('cf_queue').value.trim(), workdir: $('cf_workdir').value.trim(),
    allele_home: $('cf_home').value.trim(), env_name: $('cf_env').value.trim(),
    password: $('cf_password').value, key_text: $('cf_key').value,
    passphrase: $('cf_pass').value, reset_fingerprint: $('cf_reset').checked
  };
  const btn = $('cf_save'); btn.disabled = true; $('cf_err').hidden = true;
  try {
    const r = editingId
      ? await api('PUT', '/api/clusters/' + editingId, body)
      : await api('POST', '/api/clusters', body);
    if (!state.activeId) { state.activeId = r.cluster.id; LS.set('easyae.active', state.activeId); }
    closeModal('clusterModal'); toast(tr('已保存'));
    await loadClusters();
  } catch (e) {
    $('cf_err').textContent = e.message; $('cf_err').hidden = false;
  } finally { btn.disabled = false; }
}

function initClusters() {
  $('btnAddCluster').addEventListener('click', () => openClusterForm(null));
  $('cf_auth').addEventListener('change', syncAuth);
  $('clusterForm').addEventListener('submit', e => { e.preventDefault(); submitCluster(); });
  $('clusterList').addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const card = b.closest('[data-id]'), id = card.dataset.id;
    const c = state.clusters.find(x => x.id === id);
    if (b.dataset.a === 'edit') return openClusterForm(c);
    if (b.dataset.a === 'use') {
      state.activeId = id; LS.set('easyae.active', id);
      renderClusters(); toast(tr('已设为当前连接')); return;
    }
    if (b.dataset.a === 'del') {
      if (b.dataset.armed !== '1') {
        b.dataset.armed = '1'; b.textContent = tr('确认删除'); b.classList.add('armed');
        setTimeout(() => { b.dataset.armed = ''; b.textContent = tr('删除'); b.classList.remove('armed'); }, 4000);
        return;
      }
      try { await api('DELETE', '/api/clusters/' + id); toast(tr('已删除')); await loadClusters(); }
      catch (er) { toast(er.message); }
      return;
    }
    if (b.dataset.a === 'test') {
      const box = $('res_' + id);
      b.disabled = true;
      box.hidden = false; box.innerHTML = '<p class="muted">' + tr('正在连接…') + '</p>';
      try {
        const r = await api('POST', '/api/clusters/' + id + '/test', {});
        testResults[id] = testHtml(r);
        box.innerHTML = testResults[id];
        if (r.fingerprint_new) await loadClusters();
      } catch (er) {
        box.innerHTML = '<div class="chk"><span class="pill err">' + tr('错误') + '</span><span>' + esc(er.message) + '</span></div>';
      } finally { b.disabled = false; }
    }
  });
  routeHooks.clusters = loadClusters;
}
