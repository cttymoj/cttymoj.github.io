/* 首屏预热：仅在 ?boot=1 时启用（用于无头截图 / 离线快照）。
   同步拉取首页所需数据，让首屏直接带内容渲染，不闪「暂无数据」。

   为什么单独成文件而不是写在 index.html 里：
   CSP 的 script-src 想彻底关掉 'unsafe-inline'，就不能留任何内联 <script>。
   内联脚本是 XSS 最直接的落点（只要能从某个输入点注入一段 <script>，
   没有 CSP 就等于执行任意代码）。挪出来后 script-src 只允许 'self' + 'unsafe-eval'
   （unsafe-eval 是 Vue 运行时编译模板所必需），攻击面小一大截。
*/
(function () {
  if (!/[?&]boot=1/.test(location.search)) return;
  var urls = ['/api/stats/overview', '/api/stats/charts', '/api/announcements',
              '/api/problems?size=100', '/api/submissions?size=8',
              '/api/ranking?size=5', '/api/contests', '/api/meta',
              '/api/problems?page=1&size=20', '/api/ranking?page=1&size=20',
              '/api/posts?page=1&size=20', '/api/submissions?page=1&size=20'];
  // 带上登录态：先恢复 token，再同步取一次 /auth/me，避免首屏闪一下"未登录"
  var token = '';
  try { token = localStorage.getItem('oj_token') || ''; } catch (e) {}
  if (token) urls.push('/api/auth/me');
  // 详情页 / 特色页按需补
  var m = /^#\/problem\/(\d+)/.exec(location.hash);
  if (m) urls.push('/api/problems/' + m[1]);
  var c = /^#\/contest\/(\d+)/.exec(location.hash);
  if (c) { urls.push('/api/contests/' + c[1]); urls.push('/api/contests/' + c[1] + '/standings'); }
  var s = /^#\/submission\/(\d+)/.exec(location.hash);
  if (s) urls.push('/api/submissions/' + s[1]);
  var p = /^#\/post\/(\d+)/.exec(location.hash);
  if (p) urls.push('/api/posts/' + p[1]);
  var u = /^#\/user\/(\d+)/.exec(location.hash);
  if (u) urls.push('/api/users/' + u[1]);
  if (/^#\/tickets/.test(location.hash)) urls.push('/api/tickets?page=1&size=20');
  var tk = /^#\/ticket\/(\d+)/.exec(location.hash);
  if (tk) urls.push('/api/tickets/' + tk[1]);
  if (/^#\/admin/.test(location.hash)) {
    urls.push('/api/tickets?size=50');
    urls.push('/api/admin/permissions');
    urls.push('/api/admin/audit');
    if (/tab=users/.test(location.hash)) urls.push('/api/admin/users');
    if (/tab=system/.test(location.hash)) urls.push('/api/admin/runtime');
  }
  var out = {};
  for (var i = 0; i < urls.length; i++) {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', urls[i], false);
      if (token) x.setRequestHeader('Authorization', 'Bearer ' + token);
      x.send(null);
      if (x.status === 200) out[urls[i]] = JSON.parse(x.responseText);
    } catch (e) { /* 忽略，正常流程会重新请求 */ }
  }
  window.__BOOT__ = out;
})();
