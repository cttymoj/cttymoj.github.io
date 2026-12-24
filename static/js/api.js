/* ============================================================
   API 封装
   ============================================================ */

/* 本地存储安全封装。
   隐私模式、禁用站点数据、无痕窗口下访问 localStorage 可能直接抛异常；
   若在顶层不捕获，会让 const 声明停在 TDZ，后续所有脚本连锁报错、整页白屏。 */
const LS = {
  get(k, dflt) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? (dflt === undefined ? null : dflt) : v;
    } catch (e) { return dflt === undefined ? null : dflt; }
  },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 忽略配额或权限错误 */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* 同上 */ } },
};

// 公网发布时，反向代理会剥掉 Authorization 请求头，只有 cookie 能一路带到后端。
// 所以 token 双写：localStorage 供前端读取，cookie 供请求携带（后端优先认头，其次认 cookie）。
const CK = {
  set(name, val, days) {
    try {
      const sec = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = name + '=' + encodeURIComponent(val)
        + '; path=/; SameSite=Lax; max-age=' + (days * 86400) + sec;
    } catch (e) { /* 隐私模式下写不了 cookie，忽略 */ }
  },
  del(name) {
    try { document.cookie = name + '=; path=/; max-age=0; SameSite=Lax'; } catch (e) { /* 同上 */ }
  },
};

/* 部署到 GitHub Pages 等静态域名时，用 window.__YMOJ_CONFIG__ 指定后端地址与分享码：
     <script>window.__YMOJ_CONFIG__={apiBase:'https://<edge-host>',share:'<sharecode>'};</script>
   同源发布（Edge 本体）时留空，全部走相对路径。 */
const CFG = window.__YMOJ_CONFIG__ || {};
const API_BASE = (CFG.apiBase || '').replace(/\/$/, '');

/* 公网网关要求**每个**请求都带 ?sharecode=...（cookie 和 Referer 都不算数）。
   首屏导航是带着这个参数的，但 SPA 之后发的 fetch 是相对路径、不带 query，
   不补上就会被网关卡成 403「链接不完整」：页面外壳正常渲染，数据全是空的。
   这里从首次加载的 URL 提取一次、存进 sessionStorage，之后所有请求自动附加。
   iframe 嵌入（自定义域名隐性转发）时 iframe 自己的 location.search 里也有这个参数，
   同样能取到，所以这套逻辑对嵌入场景也成立。 */
const SHARE = CFG.share || (function () {
  try {
    const v = new URLSearchParams(location.search).get('sharecode');
    if (v) { try { sessionStorage.setItem('oj_share', v); } catch (e) { /* 无痕模式 */ } return v; }
    try { return sessionStorage.getItem('oj_share') || ''; } catch (e) { return ''; }
  } catch (e) { return ''; }
})();
function withShare(path) {
  if (!SHARE) return path;
  return path + (path.indexOf('?') === -1 ? '?' : '&') + 'sharecode=' + encodeURIComponent(SHARE);
}
function apiUrl(path) { return API_BASE + '/api' + withShare(path); }

const Api = {
  token: LS.get('oj_token', ''),
  setToken(t) { this.token = t; LS.set('oj_token', t); if (t) CK.set('oj_token', t, 7); else CK.del('oj_token'); },
  clearToken() { this.token = ''; LS.del('oj_token'); CK.del('oj_token'); },
  async req(method, path, body) {
    // 首屏预热命中（?boot=1 快照模式）：预取按 /api/xxx 存，这里按相对路径查
    if (method === 'GET' && window.__BOOT__) {
      const hit = window.__BOOT__['/api' + path] || window.__BOOT__[path];
      if (hit) return hit;
    }
    const opts = { method, headers: {} };
    if (this.token) {
      // 三种载体同时发：公网反向代理会塞自己的 Authorization 头、还会丢掉 cookie 里的
      // 自定义项，后端逐个校验取其有效者，这里多带一份不吃亏。
      opts.headers['Authorization'] = 'Bearer ' + this.token;
      opts.headers['X-OJ-Token'] = this.token;
    }
    if (body !== undefined && body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(apiUrl(path), opts);
    } catch (e) {
      throw new Error('无法连接到服务器');
    }
    const text = await res.text();
    let data = {};
    if (text) { try { data = JSON.parse(text); } catch (e) { data = {}; } }
    if (!res.ok) {
      if (res.status === 401 && this.token) this.clearToken();
      // 封禁：后端全站拦成 403 {banned:true}。这里统一把人送到申诉页，
      // 否则页面会停在一个到处报错、点哪儿都没反应的空壳上。
      // 用 hash 判断而不是「当前在哪页」，避免申诉页自己请求时反复重定向。
      if (res.status === 403 && data && data.banned) {
        if (location.hash.indexOf('#/appeal') !== 0) location.hash = '#/appeal';
      }
      // 把结构化字段一起挂到 Error 上：前端要靠 need_captcha 决定要不要弹验证码
      const err = new Error(data.error || ('请求失败 (' + res.status + ')'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },
  get(p) { return this.req('GET', p); },
  post(p, b) { return this.req('POST', p, b || {}); },
  put(p, b) { return this.req('PUT', p, b || {}); },
  del(p) { return this.req('DELETE', p); },
  /* 给 <a download> / window.open 用的地址。
     浏览器直接跳转不会带 Authorization 头，公网反向代理还会丢掉自定义 cookie，
     所以 token 走 query —— 后端 _token_candidates 认这一种。 */
  fileUrl(path, extra) {
    const p = new URLSearchParams();
    if (this.token) p.set('token', this.token);
    if (SHARE) p.set('sharecode', SHARE);
    Object.keys(extra || {}).forEach(k => {
      if (extra[k] !== undefined && extra[k] !== null) p.set(k, extra[k]);
    });
    const qs = p.toString();
    return API_BASE + '/api' + path + (qs ? '?' + qs : '');
  },
  /* 上传原始字节（测试数据 zip）。不用 multipart：后端直接收请求体，
     前端少拼一层表单，出错信息也能按 JSON 正常解析。 */
  async upload(path, blob) {
    const opts = { method: 'POST', headers: {} };
    if (this.token) {
      opts.headers['Authorization'] = 'Bearer ' + this.token;
      opts.headers['X-OJ-Token'] = this.token;
    }
    opts.headers['Content-Type'] = (blob && blob.type) || 'application/octet-stream';
    opts.body = blob;
    let res;
    try { res = await fetch('/api' + withShare(path), opts); }
    catch (e) { throw new Error('无法连接到服务器'); }
    const text = await res.text();
    let data = {};
    if (text) { try { data = JSON.parse(text); } catch (e) { data = {}; } }
    if (!res.ok) {
      const err = new Error(data.error || ('上传失败 (' + res.status + ')'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },
};

// 老会话（只存了 localStorage）访问公网版时补齐 cookie，否则读接口会 401
if (Api.token) CK.set('oj_token', Api.token, 7);
