/* ===== 中英文界面 =====
   语言在页面加载时确定（读 localStorage，没有就看浏览器语言）；切换语言后重新加载页面。
   静态 HTML 用“中文原文作 key”的整段翻译；脚本里的动态文字用 tr('中文') / tr('…{*}…')。 */
const LANG = (() => {
  let v = null;
  try { v = localStorage.getItem('easyfastae.lang'); } catch (e) {}
  if (v === 'zh' || v === 'en') return v;
  return /^zh/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '') ? 'zh' : 'en';
})();
const I18N_EN = /*I18N_EN*/{}/*END*/;
const I18N_PAT = [];
Object.keys(I18N_EN).forEach(k => {
  if (k.indexOf('{*}') < 0) return;
  I18N_PAT.push([new RegExp('^' + k.split('{*}').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)') + '$'), I18N_EN[k]]);
});
const CJK = /[\u3400-\u9fff\uff00-\uffef]/;

function tr(s) {
  if (LANG === 'zh' || typeof s !== 'string' || !CJK.test(s)) return s;
  const v = I18N_EN[s];
  if (v !== undefined) return v;
  for (let i = 0; i < I18N_PAT.length; i++) {
    const m = s.match(I18N_PAT[i][0]);
    if (m) { let n = 1; return I18N_PAT[i][1].replace(/\{\*\}/g, () => tr(m[n++] || '')); }
  }
  return s;
}

const I18N_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const i18nKey = s => s.replace(/\s+/g, ' ').trim();

function i18nWalk(el, visit) {
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE') return;
  I18N_ATTRS.forEach(a => {
    const v = el.getAttribute && el.getAttribute(a);
    if (v && CJK.test(v)) visit('attr', el, a, v);
  });
  if (tag === 'PRE' || tag === 'TEXTAREA') return;
  const kids = Array.prototype.slice.call(el.childNodes);
  // 含行内标签（b/code/span/a…）的段落按整段翻译，避免句子被标签切碎；
  // 导航这种“<svg> + 纯文本”的元素仍然逐文本节点翻译，避免把 svg 路径写进词典
  const INLINE = { B: 1, STRONG: 1, CODE: 1, SPAN: 1, I: 1, EM: 1, A: 1, SMALL: 1, BR: 1 };
  const inlineChild = Array.prototype.some.call(el.children, c => INLINE[c.tagName]);
  const mixed = inlineChild && kids.some(n => n.nodeType === 3 && CJK.test(n.nodeValue));
  if (mixed && visit('html', el, null, i18nKey(el.innerHTML))) return;
  kids.forEach(n => {
    if (n.nodeType === 3) { if (CJK.test(n.nodeValue)) visit('text', n, null, i18nKey(n.nodeValue)); }
    else if (n.nodeType === 1) i18nWalk(n, visit);
  });
}

function i18nStatic(root) {
  document.documentElement.lang = LANG === 'en' ? 'en' : 'zh-CN';
  document.title = tr(document.title);
  if (LANG !== 'en') return;
  const scope = root || document.querySelector('.app');
  if (!scope) return;
  i18nWalk(scope, (kind, node, attr, key) => {
    const v = tr(key);
    if (v === key) return false;
    if (kind === 'attr') node.setAttribute(attr, v);
    else if (kind === 'html') node.innerHTML = v;
    else { const m = node.nodeValue.match(/^(\s*)[\s\S]*?(\s*)$/); node.nodeValue = m[1] + v + m[2]; }
    return true;
  });
}

/* 动态渲染出来的块：渲染完再走一遍静态翻译 */
function i18nRefresh(root) { if (LANG === 'en') i18nStatic(root); }

function setLang(l) {
  if (l === LANG) return;
  try { localStorage.setItem('easyfastae.lang', l); } catch (e) {}
  location.reload();
}
