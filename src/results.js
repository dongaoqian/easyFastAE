/* ===== 结果页的画图工具 (只依赖 canvas, 不引第三方库) ===== */
function aeCss(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
function aePrepCanvas(cv, height) {
  const W = cv.parentElement.clientWidth || 600;
  const H = height || 220;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.height = H + 'px';
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  return { g, W, H };
}

function aeDrawHistogram(cv, hist, opts) {
  const { g, W, H } = aePrepCanvas(cv, (opts && opts.height) || 220);
  const text = aeCss('--fg', '#1f2933'), muted = aeCss('--muted', '#6b7785');
  const accent = aeCss('--accent', '#2f6f4e'), line = aeCss('--line', '#e2e6ec');
  const m = { l: 44, r: 12, t: 12, b: 30 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  if (!hist || !hist[2] || !hist[2].length) {
    g.fillStyle = muted; g.font = '13px sans-serif'; g.textAlign = 'center';
    g.fillText('还没有数据', W / 2, H / 2); return;
  }
  const lo = Number(hist[0]), hi = Number(hist[1]), counts = hist[2];
  const maxC = Math.max.apply(null, counts) || 1;
  g.strokeStyle = text; g.globalAlpha = .55; g.lineWidth = 1;
  g.beginPath(); g.moveTo(m.l, m.t); g.lineTo(m.l, m.t + ph); g.lineTo(m.l + pw, m.t + ph); g.stroke();
  g.globalAlpha = 1;
  const bw = pw / counts.length;
  for (let i = 0; i < counts.length; i++) {
    const h = ph * (counts[i] / maxC);
    g.fillStyle = accent;
    g.globalAlpha = .75;
    g.fillRect(m.l + i * bw + 0.5, m.t + ph - h, Math.max(1, bw - 1), h);
  }
  g.globalAlpha = 1;
  g.fillStyle = muted; g.font = '11px sans-serif'; g.textAlign = 'center';
  const ticks = 5;
  for (let i = 0; i <= ticks; i++) {
    const v = lo + (hi - lo) * i / ticks;
    g.fillText(v.toFixed(1), m.l + pw * i / ticks, H - 8);
  }
  g.textAlign = 'right'; g.textBaseline = 'middle';
  g.fillText(String(maxC), m.l - 6, m.t + 6);
  g.fillText('0', m.l - 6, m.t + ph);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText((opts && opts.xlabel) || 'log10(TPM + 1)', m.l + pw / 2, H - 20);
  g.strokeStyle = line;
}

function aeDrawBars(cv, items, opts) {
  const { g, W, H } = aePrepCanvas(cv, (opts && opts.height) || 220);
  const text = aeCss('--fg', '#1f2933'), muted = aeCss('--muted', '#6b7785');
  const accent = aeCss('--accent2', '#e4572e');
  if (!items || !items.length) {
    g.fillStyle = muted; g.font = '13px sans-serif'; g.textAlign = 'center';
    g.fillText('还没有数据', W / 2, H / 2); return;
  }
  const m = { l: 118, r: 46, t: 8, b: 8 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const maxV = Math.max.apply(null, items.map(d => d.value)) || 1;
  const rowH = ph / items.length;
  items.forEach((d, i) => {
    const y = m.t + i * rowH;
    const w = pw * (d.value / maxV);
    g.fillStyle = accent; g.globalAlpha = .8;
    g.fillRect(m.l, y + rowH * 0.18, Math.max(1, w), rowH * 0.64);
    g.globalAlpha = 1;
    g.fillStyle = text; g.font = '11px ' + (opts && opts.mono || 'ui-monospace, Menlo, monospace');
    g.textAlign = 'right'; g.textBaseline = 'middle';
    let label = String(d.label);
    if (label.length > 20) label = label.slice(0, 19) + '…';
    g.fillText(label, m.l - 6, y + rowH / 2);
    g.textAlign = 'left'; g.fillStyle = muted;
    g.fillText(opts && opts.fmt ? opts.fmt(d.value) : String(Math.round(d.value * 100) / 100), m.l + w + 6, y + rowH / 2);
  });
}
