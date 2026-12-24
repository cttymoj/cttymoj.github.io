/* 初始化兜底：若脚本未能挂载（浏览器禁用了存储 / JS 出错），
   不要让 v-cloak 把页面永久隐藏，给出可读提示。

   单独成文件的原因同 boot-preload.js：为了让 CSP 彻底不用 'unsafe-inline'。
*/
setTimeout(function () {
  var el = document.getElementById('app');
  if (!el || !el.hasAttribute('v-cloak')) return;
  el.removeAttribute('v-cloak');
  var tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);' +
    'padding:24px 28px;border-radius:14px;background:#fff;border:1px solid #e2e6f1;' +
    'box-shadow:0 18px 48px -18px rgba(15,23,42,.28);font:14px/1.7 system-ui,sans-serif;' +
    'color:#0e1322;max-width:420px;text-align:center;z-index:9999';
  var title = document.createElement('b');
  title.style.fontSize = '16px';
  title.textContent = '页面没能正常加载';
  var desc = document.createElement('span');
  desc.style.color = '#545e73';
  desc.textContent = '请刷新重试。若浏览器处于无痕模式或禁用了站点数据，部分功能可能受限。';
  tip.appendChild(title);
  tip.appendChild(document.createElement('br'));
  tip.appendChild(desc);
  document.body.appendChild(tip);
}, 6000);
