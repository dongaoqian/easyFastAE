/* ===== AI 设置 + 启动 ===== */
function aiShowState() {
  const s = state.ai;
  $('ai_state').textContent = (s.has_key ? tr('已保存 API Key') : tr('还没有保存 API Key')) +
    (s.base_url ? tr('；Base URL: ') + s.base_url : '') +
    (s.model ? tr('；模型: ') + s.model : '') +
    (s.system_certs ? tr('；使用系统证书库') : '');
  if ($('aiChip')) {
    $('aiChip').textContent = s.has_key ? tr('已保存') : tr('未设置');
    $('aiChip').classList.toggle('on', !!s.has_key);
  }
}
async function aiLoad() {
  if (!state.backend) { $('ai_state').textContent = tr('需要运行程序才能保存设置。'); return; }
  try {
    Object.assign(state.ai, await api('GET', '/api/ai/settings'));
    if (state.ai.base_url) $('ai_base').value = state.ai.base_url;
    if (state.ai.model) $('ai_model').value = state.ai.model;
    if (state.ai.ca_bundle) $('ai_ca').value = state.ai.ca_bundle;
    aiShowState();
  } catch (e) { $('ai_state').textContent = e.message; }
}
function aiErr(msg) { const el = $('ai_msg'); el.textContent = msg; el.hidden = !msg; }

function initAi() {
  $('ai_save').addEventListener('click', async () => {
    aiErr('');
    const btn = $('ai_save'); btn.disabled = true;
    try {
      const body = {
        base_url: $('ai_base').value.trim(), model: $('ai_model').value.trim(),
        ca_bundle: $('ai_ca').value.trim(), api_key: $('ai_key').value.trim()
      };
      Object.assign(state.ai, await api('POST', '/api/ai/settings', body));
      $('ai_key').value = '';
      aiShowState(); toast(tr('已保存'));
    } catch (e) { aiErr(e.message); }
    finally { btn.disabled = false; }
  });
  $('ai_test').addEventListener('click', async () => {
    aiErr('');
    const btn = $('ai_test'); btn.disabled = true;
    try {
      const r = await api('POST', '/api/ai/test', {});
      toast(r.reply
        ? tr('DeepSeek 可用：{*}').replace('{*}', String(r.reply).slice(0, 40))
        : tr('DeepSeek 连接成功（模型这次没有返回文本）'));
    } catch (e) { aiErr(e.message); }
    finally { btn.disabled = false; }
  });
  $('ai_clear').addEventListener('click', async () => {
    aiErr('');
    try {
      Object.assign(state.ai, await api('POST', '/api/ai/settings', { clear_key: true }));
      aiShowState(); toast(tr('已删除保存的 Key'));
    } catch (e) { aiErr(e.message); }
  });
  routeHooks.ai = aiLoad;
}

/* ===== 启动 ===== */
(async function boot() {
  initChrome();
  initCfgPage();
  initFlncPage();
  initClusters();
  initSetupPage();
  initResults();
  initAgent();
  initAi();

  document.querySelectorAll('#langZh,#langEn').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === LANG));
    b.addEventListener('click', () => setLang(b.dataset.lang));
  });

  state.backend = await detectBackend();
  state.activeId = LS.get('easyae.active') || '';
  const chip = $('modeChip');
  chip.textContent = state.backend ? tr('已连接程序') : tr('只读预览');
  chip.classList.toggle('on', state.backend);
  chip.title = state.backend
    ? tr('已连接本机的 easyFastAE 程序，可以登录服务器和使用 AI')
    : tr('没有连接到程序：脚本生成和画图可用，登录服务器与 AI 需要在本机运行 python app.py');

  if (state.backend) {
    try { state.clusters = (await api('GET', '/api/clusters')).clusters; } catch (e) {}
    try { Object.assign(state.ai, await api('GET', '/api/ai/settings')); } catch (e) {}
  }
  $('clustersStatic').hidden = state.backend;
  $('agStatic').hidden = state.backend;
  if ($('homeStatic')) $('homeStatic').hidden = state.backend;
  renderAgSel();
  rsClusters();
  route();
  i18nStatic();
})();
