/* admin.bundle.js — 由 build_bundles.py 生成，勿手改 */
/* ===== js/api.js ===== */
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

/* ===== js/components.js ===== */
/* ============================================================
   全局状态 + 通用组件
   ============================================================ */
const { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick, createApp } = Vue;

const store = reactive({
  user: null,
  ready: false,
  theme: LS.get('oj_theme', 'light'),
  toasts: [],
  toastSeq: 0,
});

function toast(msg, type) {
  const id = ++store.toastSeq;
  store.toasts.push({ id, msg, type: type || 'info' });
  setTimeout(() => {
    const i = store.toasts.findIndex(t => t.id === id);
    if (i >= 0) store.toasts.splice(i, 1);
  }, 2600);
}

function avatarColor(name) {
  const palette = ['#3a5bd9', '#0d9f9a', '#7b4bd6', '#c2410c', '#0f9d58', '#b91c5c', '#0369a1', '#a16207'];
  let h = 0;
  const s = String(name || '?');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

/* ---------------- 角色与权限（前端只决定「显示什么」，校验全在服务端） ---------------- */
const ROLE_NAMES = {
  owner: '站长',
  super_admin: '大管理',
  admin: '管理员',
  problem_admin: '题目管理员',
  contest_admin: '比赛管理员',
  solution_admin: '题解管理员',
  user_admin: '用户管理员',
  moderator: '版主',
  user: '成员',
};

function roleName(role) {
  return ROLE_NAMES[role] || '成员';
}

function canPerm(key) {
  const u = store.user;
  if (!u) return false;
  if (u.role === 'owner') return true;          // 站长恒为全权
  // 传数组表示「任一满足即可」，用于「有任一题目权限就能进题目页」这类判断
  if (Array.isArray(key)) {
    return Array.isArray(u.perms) && key.some(k => u.perms.indexOf(k) >= 0);
  }
  return Array.isArray(u.perms) && u.perms.indexOf(key) >= 0;
}

/* 有没有资格进管理后台：拿到任意一个后台权限点即可 */
function canAdmin() {
  const u = store.user;
  if (!u) return false;
  if (u.role === 'owner') return true;
  return Array.isArray(u.perms) && u.perms.length > 0;
}

function avatarStyle(name) {
  const c = avatarColor(name);
  return { background: 'linear-gradient(135deg,' + c + ',' + c + 'cc)' };
}

/* 选图后先在本地裁成 192×192 再上传：省流量，也保证头像框里不会变形。
   导航栏的「更换头像」和账号设置页共用这一段，别各写一份。 */
function cropAvatarFile(file, cb) {
  if (!file) return;
  if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type)) {
    return toast('请选择 JPG / PNG / GIF / WebP 图片', 'err');
  }
  if (file.size > 10 * 1024 * 1024) return toast('图片太大，请换一张小一些的', 'err');
  const img = new Image();
  img.onload = () => {
    const side = Math.min(img.width, img.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side,
                  0, 0, 192, 192);
    cb(canvas.toDataURL('image/jpeg', 0.88));
  };
  img.onerror = () => toast('这张图片读不出来', 'err');
  img.src = URL.createObjectURL(file);
}

/* 用户名按身份染色：站长金、管理员紫、版主青，其余按 Rating 分档（红/橙/绿/蓝/灰）。
   被封禁的人是棕名 —— 棕名不是手动涂的颜色，而是封禁状态的直接结果。
   颜色只影响观感，不代表任何权限——权限永远看 perms 数组。
   具体算哪个颜色由后端 usercolor.py 决定（color 字段），前端只做映射。 */
const NAME_CLASS = {
  gold: 'n-owner', purple: 'n-admin', cyan: 'n-mod',
  red: 'n-red', orange: 'n-orange', green: 'n-green', blue: 'n-blue',
  gray: 'n-gray', brown: 'n-brown',
};

function nameClass(role) {
  return NAME_CLASS[({ owner: 'gold', admin: 'purple', moderator: 'cyan' })[role]] || '';
}

/* 取用户最终生效的颜色类。后端给了 u.color 就以它为准，没给再按角色兜底。 */
function userColor(u) {
  if (!u) return '';
  if (u.color) return NAME_CLASS[u.color] || '';
  return nameClass(u.role);
}

/* 标签兼容层：新接口返回 tags 数组，老接口只有一个 tag 字符串。 */
function userTags(u) {
  if (!u) return [];
  if (Array.isArray(u.tags)) return u.tags;
  return u.tag ? [{ t: u.tag, c: '' }] : [];
}

/* 通知：顶栏铃铛用。只存未读数和最近几条，点开时再拉完整列表。 */
const notif = reactive({ unread: 0, items: [], open: false });

async function loadNotifications() {
  if (!store.user) { notif.unread = 0; notif.items = []; return; }
  try {
    const d = await Api.get('/notifications?size=12');
    notif.unread = d.unread || 0;
    notif.items = d.items || [];
  } catch (e) { /* 通知失败不影响页面 */ }
}

async function markNotificationsRead(ids) {
  try {
    const d = await Api.post('/notifications/read', ids ? { ids } : {});
    notif.unread = d.unread || 0;
    if (!ids) notif.items.forEach(n => { if (!n.read_at) n.read_at = Date.now() / 1000; });
  } catch (e) { /* 同上 */ }
}

/* 统一的「昵称 + 标签」渲染：名单、帖子、排行榜到处都要用，
   做成组件省得每个模板里都抄一遍类名判断 */
const UName = {
  props: { u: { type: Object, required: true } },
  methods: { userColor, userTags, nameClass },
  template: `<span class="uname" :class="{ 'uname-banned': u.color === 'brown' }">
    <span :class="userColor(u)">{{ u.nickname || u.username }}</span>
    <span v-for="t in userTags(u)" :key="t.t" class="uname-tag" :class="t.c ? 'ut-' + t.c : ''">{{ t.t }}</span>
  </span>`,
};

/* ---------------- Markdown（对齐洛谷） ----------------
   洛谷的题面/题解是 GFM + KaTeX。之前的实现是自己写的一套「符号替换」：
   \frac{a}{b} 变成 (a)/(b)、\sqrt 变成 √、\begin{pmatrix} 直接消失，
   跟洛谷的观感差得远。现在改用真正的 KaTeX，语法与洛谷一致：
     · 行内 $...$ 、行间 $$...$$
     · 完整 LaTeX 子集（矩阵、分段函数、\displaystyle、\bmod、\leqslant …）
     · GFM 表格 / 删除线 / 自动链接，以及洛谷的 :::info 之类 Callout 容器
   KaTeX 没加载成功时退回到纯文本显示公式源码，至少不会白屏。
*/
const _KATEX_OK = () => typeof katex !== 'undefined' && katex.renderToString;

function renderTex(tex, displayMode) {
  const src = String(tex == null ? '' : tex);
  if (!_KATEX_OK()) {
    // 兜底：把公式源码原样显示出来，比替换成乱七八糟的符号诚实
    return '<span class="math-fallback">' + escapeHtml(src) + '</span>';
  }
  try {
    // trust=false：禁止 \href / \url 之类的链接与内联样式，题目内容来自其他用户
    return katex.renderToString(src, {
      displayMode: !!displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'html',
      macros: {
        // 洛谷常见写法：\bmod 在 KaTeX 里原生支持，这里只补几个国内题面常用的
        '\\R': '\\mathbb{R}',
        '\\N': '\\mathbb{N}',
        '\\Z': '\\mathbb{Z}',
      },
    });
  } catch (e) {
    return '<span class="math-fallback">' + escapeHtml(src) + '</span>';
  }
}

/* 把文本里所有公式抽出来换成占位符，交给 marked 时就是普通行内文本。
   最后再统一替换成 KaTeX 结果，这样公式里的 _ * | 等字符不会被当成
   Markdown 语法（$a_1 * b_2$ 不会被斜体化）。 */
function _extractMath(src) {
  const store = [];
  const put = (tex, displayMode) => {
    store.push({ tex: tex, display: displayMode });
    return '\u0000M' + (store.length - 1) + '\u0000';
  };
  let s = String(src);
  // 1) 代码块与行内代码先抽走，公式识别不能进代码
  const codes = [];
  s = s.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, m => {
    codes.push(m);
    return '\u0000C' + (codes.length - 1) + '\u0000';
  });
  // 2) 行间公式 $$...$$（可跨行）。允许同一行写 $$x$$ 的形式。
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex) => put(tex.trim(), true));
  // 3) 行内公式 $...$：不跨行、不匹配 $ 后紧跟数字再空格再数字（避免把价格 $5 当公式）
  s = s.replace(/(^|[^\\$])\$(?!\s)([^\n$]{1,800}?)(?<!\s)\$/g,
    (m, pre, tex) => pre + put(tex, false));
  // 4) \( ... \) / \[ ... \] 也一并支持（有些题面从别处搬过来）
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex) => put(tex.trim(), true));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (m, tex) => put(tex, false));
  return { text: s, store: store, codes: codes };
}

function _restoreCodes(s, codes) {
  return s.replace(/\u0000C(\d+)\u0000/g, (m, i) => codes[+i]);
}

/* 洛谷的 Callout 容器：:::info[标题] … :::  /  :::success / :::warning / :::error
   渲染成带颜色的提示块。directive 名字后可以带 [标题] 和 {open} 之类属性。 */
const CALLOUT_TYPES = {
  info: { cls: 'note-info', icon: 'ℹ' },
  success: { cls: 'note-success', icon: '✔' },
  warning: { cls: 'note-warning', icon: '⚠' },
  error: { cls: 'note-error', icon: '✖' },
};

function _renderCallouts(src) {
  // 逐行扫描：遇到 :::type[title] 开始记录，直到独立的 ::: 结束（允许嵌套，但只处理一层）
  const lines = String(src).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*:{3,}\s*([a-zA-Z]+)\s*(?:\[([^\]]*)\])?\s*(?:\{[^}]*\})?\s*$/.exec(lines[i]);
    if (open) {
      const type = open[1].toLowerCase();
      const title = (open[2] || '').trim();
      const info = CALLOUT_TYPES[type];
      if (info) {
        // 收集到配对的 :::
        const buf = [];
        let depth = 1;
        let j = i + 1;
        for (; j < lines.length; j++) {
          const l = lines[j];
          if (/^\s*:{3,}\s*[a-zA-Z]+\s*(?:\[[^\]]*\])?\s*(?:\{[^}]*\})?\s*$/.test(l)) depth++;
          else if (/^\s*:{3,}\s*$/.test(l)) {
            depth--;
            if (depth === 0) break;
          }
          buf.push(l);
        }
        if (depth === 0) {
          out.push('<div class="md-note ' + info.cls + '">');
          out.push('<div class="md-note-head"><span class="md-note-icon">' + info.icon + '</span>'
            + (title ? '<span class="md-note-title">' + escapeHtml(title) + '</span>' : '')
            + '</div>');
          out.push('<div class="md-note-body">');
          out.push(_renderCallouts(buf.join('\n')));
          out.push('</div></div>');
          i = j;
          continue;
        }
      }
    }
    out.push(lines[i]);
  }
  return out.join('\n');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

(function initMarked() {
  if (typeof marked === 'undefined') return;
  const renderer = new marked.Renderer();

  /* 兼容 marked v4 与 v12 两套渲染器签名：
       v4 : code(code, infostring, escaped)   table(header, body)
       v12: code({ text, lang, escaped })     table({ header, body })
     本仓库 vendor 里的 marked.min.js 头部标着 v12，但 Renderer 实际是 v4 的位置参数版，
     这里统一归一化成对象再取字段，避免版本漂移导致代码块渲染成空块。 */
  const norm = (a, b, c) => (a && typeof a === 'object') ? a : { text: a, lang: b, escaped: c };

  renderer.code = function (a, b, c) {
    const token = norm(a, b, c);
    const text = token.text == null ? '' : String(token.text);
    const lang = String(token.lang || '').trim().split(/\s+/)[0];
    let body;
    try {
      body = (lang && window.hljs && hljs.getLanguage(lang))
        ? hljs.highlight(text, { language: lang }).value
        : escapeHtml(text);
    } catch (e) { body = escapeHtml(text); }
    const langCls = lang ? ' language-' + escapeHtml(lang) : '';
    return '<pre class="code-block"><code class="hljs' + langCls + '">' + body + '</code></pre>';
  };

  // 表格：不自己拼 HTML，先拿默认实现的结果，再包一层可横向滚动容器。
  const defaultTable = renderer.table.bind(renderer);
  renderer.table = function (a, b) {
    const out = (a && typeof a === 'object') ? defaultTable(a) : defaultTable(a, b);
    return '<div class="md-table-wrap">' + out + '</div>';
  };

  marked.use({ renderer, gfm: true, breaks: false, headerIds: false, mangle: false });
})();

function renderMd(text) {
  if (!text) return '';
  const raw = String(text);
  const { text: src, store, codes } = _extractMath(raw);
  // 代码必须在交给 marked 之前放回去：抽走只是为了不让公式识别进到代码里，
  // 但 marked 还得看到 ``` 和 ` 才能渲染代码块 / 行内代码。
  // 公式占位符 \u0000M…\u0000 不是 Markdown 特殊字符，可以安全带着过一遍。
  const withCodes = _restoreCodes(src, codes);
  let html = '';
  try {
    html = marked.parse(_renderCallouts(withCodes));
  } catch (e) {
    html = '<p>' + escapeHtml(raw) + '</p>';
  }
  // 公式占位符替换成真正的 KaTeX 输出
  html = html.replace(/\u0000M(\d+)\u0000/g, (m, i) => {
    const it = store[+i];
    if (!it) return '';
    return renderTex(it.tex, it.display);
  });
  // 行间公式单独一段时，去掉外面那层多余的 <p>
  html = html.replace(/<p>\s*(<span class="katex-display">[\s\S]*?<\/span>)\s*<\/p>/g, '$1');
  try {
    return DOMPurify.sanitize(html, {
      ADD_TAGS: ['span', 'sup', 'sub', 'math', 'semantics', 'annotation', 'mrow', 'mi', 'mo',
        'mn', 'msup', 'msub', 'mfrac', 'msqrt', 'mstyle', 'mtext', 'mspace', 'mtable',
        'mtr', 'mtd', 'menclose', 'munder', 'mover', 'munderover', 'mpadded', 'mphantom',
        'mmultiscripts', 'mprescripts', 'none'],
      ADD_ATTR: ['class', 'target', 'style', 'aria-hidden', 'encoding', 'mathvariant',
        'xmlns', 'display', 'columnalign', 'rowspacing', 'columnspacing', 'stretchy',
        'fence', 'separator', 'lspace', 'rspace', 'width', 'height', 'depth', 'voffset',
        'accent', 'accentunder', 'linethickness', 'scriptlevel', 'displaystyle',
        'scriptminsize', 'scriptsizemultiplier', 'movablelimits'],
    });
  } catch (e) {
    return html;
  }
}

/* ---------------- 状态映射 ---------------- */
const STATUS_MAP = {
  'Accepted': { short: 'AC', label: '答案正确', cls: 'ac', color: 'var(--ok)' },
  'Wrong Answer': { short: 'WA', label: '答案错误', cls: 'wa', color: 'var(--err)' },
  'Time Limit Exceeded': { short: 'TLE', label: '时间超限', cls: 'tle', color: 'var(--warn)' },
  'Memory Limit Exceeded': { short: 'MLE', label: '内存超限', cls: 'tle', color: 'var(--warn)' },
  'Runtime Error': { short: 'RE', label: '运行错误', cls: 're', color: 'var(--purple)' },
  'Compile Error': { short: 'CE', label: '编译错误', cls: 'ce', color: 'var(--text-3)' },
  'Output Limit Exceeded': { short: 'OLE', label: '输出超限', cls: 'tle', color: 'var(--warn)' },
  'System Error': { short: 'SE', label: '系统错误', cls: 'ce', color: 'var(--text-3)' },
  'Pending': { short: '···', label: '等待评测', cls: 'pending', color: 'var(--brand)' },
  'Judging': { short: '···', label: '评测中', cls: 'pending', color: 'var(--brand)' },
};

function statusOf(s) {
  return STATUS_MAP[s] || { short: '?', label: s || '未知', cls: 'ce', color: 'var(--text-3)' };
}

// 洛谷 9 档：第 0 档「暂无评定」放在末尾仅为兼容旧索引，展示时用独立灰色样式
const DIFF_ORDER = ['入门', '普及-', '普及/提高-', '普及+/提高', '提高', '提高+/省选-', '省选/NOI-', 'NOI/NOI+/CTSC', '暂无评定'];
const COMPARE_MODE_NAME = { exact: '严格比较', token: '忽略空白', line: '逐行比较', float: '浮点比较', spj: 'SPJ 特判' };
const PROBLEM_TYPE_NAME = { standard: '标准题', interactive: '交互题', function: '函数题', output_only: '提交答案题', choice: '选择题' };
const CONTEST_RULE_NAME = { ACM: 'ACM 赛制', OI: 'OI 赛制', ICPC: 'ICPC 赛制', SCORE: '分数赛', CF: 'CF 赛制' };
const CONTEST_KIND_NAME = { private: '个人赛', invitational: '邀请赛', public: '公开赛', weekly: '周赛', team: '团队赛' };
function diffIndex(d) {
  const i = DIFF_ORDER.indexOf(d);
  return i < 0 ? 0 : i;
}

function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes());
}

function timeAgo(ts) {
  if (!ts) return '—';
  const diff = Math.floor(Date.now() / 1000) - ts;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
  if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' 天前';
  return fmtTime(ts).slice(0, 10);
}

/* ============================================================
   通用组件
   ============================================================ */
const StatusBadge = {
  props: { status: String, big: Boolean },
  computed: {
    info() { return statusOf(this.status); },
  },
  template: `
    <span class="badge" :class="info.cls" :style="big ? 'height:26px;font-size:12.5px;padding:0 11px' : ''">
      {{ big ? info.label : info.short }}
    </span>`,
};

const DiffTag = {
  props: { difficulty: String },
  computed: { idx() { return diffIndex(this.difficulty); } },
  template: `<span class="diff" :class="'diff-' + idx"><i class="dot"></i>{{ difficulty || '未分级' }}</span>`,
};

const Pager = {
  // total / size 是可选的：只传 page + pages 时行为和以前完全一样；
  // 后台这类长表格会额外传 total / size，好在页码旁边直接写「共 N 条 / 第 X 页」，
  // 免得只显示一页时用户以为整站只有这么点数据。
  props: {
    page: { type: Number, default: 1 },
    pages: { type: Number, default: 1 },
    total: { type: Number, default: 0 },
    size: { type: Number, default: 0 },
    jump: { type: Boolean, default: false },   // 页数很多时给个「跳到第几页」
  },
  emits: ['go'],
  data() { return { jumpTo: '' }; },
  computed: {
    buttons() {
      const out = [];
      const total = this.pages, cur = this.page;
      if (total <= 7) { for (let i = 1; i <= total; i++) out.push(i); return out; }
      out.push(1);
      let start = Math.max(2, cur - 1), end = Math.min(total - 1, cur + 1);
      if (cur <= 3) { start = 2; end = 4; }
      if (cur >= total - 2) { start = total - 3; end = total - 1; }
      if (start > 2) out.push('…');
      for (let i = start; i <= end; i++) out.push(i);
      if (end < total - 1) out.push('…');
      out.push(total);
      return out;
    },
    // 当前页对应第几条到第几条，例如「第 51–100 条，共 3868 条」
    range() {
      if (!this.total || !this.size) return '';
      const from = (this.page - 1) * this.size + 1;
      const to = Math.min(this.total, this.page * this.size);
      return `第 ${from}–${to} 条，共 ${this.total} 条`;
    },
    showJump() { return this.jump && this.pages > 7; },
  },
  methods: {
    go(b) {
      if (b === '…') return;
      if (b < 1 || b > this.pages || b === this.page) return;
      this.$emit('go', b);
    },
    doJump() {
      const n = parseInt(this.jumpTo, 10);
      this.jumpTo = '';
      if (!isNaN(n) && n >= 1 && n <= this.pages) this.go(n);
    },
  },
  template: `
    <div class="pager-bar" v-if="pages > 1 || range">
      <div class="pager">
        <template v-if="pages > 1">
          <button :disabled="page <= 1" @click="$emit('go', page - 1)">‹</button>
          <button v-for="(b, i) in buttons" :key="i" :class="{ on: b === page }"
                  :disabled="b === '…'" @click="go(b)">{{ b }}</button>
          <button :disabled="page >= pages" @click="$emit('go', page + 1)">›</button>
        </template>
      </div>
      <div class="pager-info" v-if="range">
        <span>{{ range }}</span>
        <span v-if="pages > 1" class="pager-pageno">第 {{ page }} / {{ pages }} 页</span>
        <label v-if="showJump" class="pager-jump">
          跳到
          <input class="input" type="number" min="1" :max="pages" v-model="jumpTo"
                 @keyup.enter="doJump" @blur="doJump">
          页
        </label>
      </div>
    </div>`,
};

const Avatar = {
  props: { name: String, size: { type: String, default: '' }, src: { type: String, default: '' } },
  data() { return { broken: false }; },
  computed: {
    initial() { return (this.name || '?').slice(0, 1).toUpperCase(); },
    style() { return avatarStyle(this.name); },
    showImg() { return !!this.src && !this.broken; },
  },
  watch: { src() { this.broken = false; } },
  /* src 有值（且未被管理员停用）就用真图片，加载失败回落到首字母色块 */
  template: `<span class="avatar" :class="size === 'lg' ? 'avatar-lg' : (size === 'sm' ? 'avatar-sm' : '')"
                     :style="showImg ? null : style">
    <img v-if="showImg" class="avatar-img" :src="src" alt="" @error="broken = true">
    <template v-else>{{ initial }}</template>
  </span>`,
};

/* 可点的头像：点一下 / 拖一张图进来就能换，被管理员停用时只显示遮罩不响应拖拽。
   放在账号设置页，省得用户先去找「选择文件」按钮。 */
const AvatarPick = {
  props: {
    name: String, src: { type: String, default: '' },
    size: { type: String, default: 'lg' }, busy: Boolean, locked: Boolean,
  },
  data() { return { dragging: false }; },
  methods: {
    onOver() { if (!this.locked) this.dragging = true; },
    onLeave() { this.dragging = false; },
    onDrop(ev) {
      this.dragging = false;
      if (this.locked) return;
      this.$emit('drop', ev);
    },
  },
  template: `<span class="avatar-pick" :class="{ locked: locked, dragging: dragging }"
      :title="locked ? '头像功能已被管理员停用' : '点击更换头像，也可以把图片拖进来'"
      @click="$emit('pick')" @dragover.prevent="onOver" @dragleave.prevent="onLeave"
      @drop.prevent="onDrop">
    <avatar :name="name" :size="size" :src="src"></avatar>
    <span class="avatar-pick-mask">{{ busy ? '处理中' : (locked ? '已停用' : '换图') }}</span>
    <slot></slot>
  </span>`,
};

const MdView = {
  props: { text: String },
  computed: { html() { return renderMd(this.text); } },
  template: `<div class="md" v-html="html"></div>`,
};

/* 代码编辑器：行号 + 自动缩进 + Tab 支持 */
const CodeEditor = {
  props: {
    modelValue: String,
    language: String,
    languages: Array,
    height: { type: String, default: '420px' },
    submitting: Boolean,
  },
  emits: ['update:modelValue', 'update:language', 'submit'],
  data() { return { lineCount: 1 }; },
  computed: {
    lines() { return Array.from({ length: this.lineCount }, (_, i) => i + 1); },
  },
  methods: {
    onInput(e) {
      this.$emit('update:modelValue', e.target.value);
      this.lineCount = Math.max(1, e.target.value.split('\n').length);
      const ta = e.target;
      this.$refs.lines.scrollTop = ta.scrollTop;
    },
    onScroll(e) { this.$refs.lines.scrollTop = e.target.scrollTop; },
    onKeydown(e) {
      if (e.key === 'Tab') {
        e.preventDefault();
        const ta = e.target;
        const start = ta.selectionStart, end = ta.selectionEnd;
        const val = ta.value;
        if (e.shiftKey) {
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          const removed = val.slice(lineStart).match(/^ {1,4}/);
          if (removed) {
            const n = removed[0].length;
            ta.value = val.slice(0, lineStart) + val.slice(lineStart + n);
            ta.selectionStart = ta.selectionEnd = Math.max(lineStart, start - n);
          }
        } else {
          ta.value = val.slice(0, start) + '    ' + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + 4;
        }
        this.$emit('update:modelValue', ta.value);
        this.lineCount = Math.max(1, ta.value.split('\n').length);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.$emit('submit');
      }
    },
    syncLines(v) {
      this.lineCount = Math.max(1, String(v || '').split('\n').length);
      nextTick(() => {
        if (this.$refs.ta && this.$refs.lines) this.$refs.lines.scrollTop = this.$refs.ta.scrollTop;
      });
    },
  },
  watch: {
    modelValue: { immediate: true, handler(v) { this.syncLines(v); } },
  },
  template: `
    <div class="editor-wrap">
      <div class="editor-bar">
        <select class="select" style="width:170px"
                :value="language" @change="$emit('update:language', $event.target.value)">
          <option v-for="l in languages" :key="l.key" :value="l.key">{{ l.name }}</option>
        </select>
        <span style="font-size:11.5px;color:#6b7688">Ctrl + Enter 提交</span>
        <span class="spacer"></span>
        <button @click="$emit('submit')">{{ submitting ? '评测中…' : '提交' }}</button>
      </div>
      <div class="editor-body" :style="{ height }">
        <div class="editor-lines" ref="lines">
          <div v-for="n in lines" :key="n">{{ n }}</div>
        </div>
        <textarea class="editor-code" ref="ta" spellcheck="false" autocomplete="off"
                  autocapitalize="off" autocorrect="off"
                  :value="modelValue" @input="onInput" @keydown="onKeydown" @scroll="onScroll"></textarea>
      </div>
      <div class="editor-foot">
        <span>{{ (modelValue || '').split('\\n').length }} 行 · {{ (modelValue || '').length }} 字符</span>
        <span class="spacer"></span>
        <span>{{ (modelValue || '').trim() ? '已就绪' : '等待输入代码' }}</span>
      </div>
    </div>`,
};

/* 迷你柱状趋势图 */
const Sparkline = {
  props: { data: Array, height: { type: Number, default: 78 } },
  computed: {
    max() { return Math.max(1, ...this.data.map(d => d.c || d.value || 0)); },
  },
  template: `
    <div class="spark" :style="{ height: height + 'px' }">
      <div v-for="(d, i) in data" :key="i" class="spark-bar"
           :style="{ height: Math.max(3, (d.c || d.value || 0) / max * 100) + '%' }"
           :title="(d.d || i) + '：' + (d.c || d.value || 0) + ' 次提交'"></div>
    </div>`,
};

/* 环形图 */
const Donut = {
  props: { items: Array, size: { type: Number, default: 116 } },
  computed: {
    total() { return this.items.reduce((s, i) => s + i.value, 0) || 1; },
    segments() {
      let acc = 0;
      const r = 50, c = 2 * Math.PI * r;
      return this.items.map(it => {
        const frac = it.value / this.total;
        const seg = { color: it.color, dash: frac * c, offset: -acc * c, frac };
        acc += frac;
        return seg;
      });
    },
    circumference() { return 2 * Math.PI * 50; },
  },
  template: `
    <svg :width="size" :height="size" viewBox="0 0 120 120" style="transform:rotate(-90deg);flex:none">
      <circle cx="60" cy="60" r="50" fill="none" stroke="var(--bg-soft)" stroke-width="14"/>
      <circle v-for="(s, i) in segments" :key="i" cx="60" cy="60" r="50" fill="none"
              :style="{ stroke: s.color }" stroke-width="14"
              :stroke-dasharray="s.dash + ' ' + (circumference - s.dash)"
              :stroke-dashoffset="s.offset" stroke-linecap="butt"/>
    </svg>`,
};

/* 半年提交热力图 */
const Heatmap = {
  props: { items: Object },
  computed: {
    weeks() {
      const map = this.items || {};
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const days = 182;
      const start = new Date(today);
      start.setDate(start.getDate() - days + 1);
      // 对齐到周日
      start.setDate(start.getDate() - start.getDay());
      const out = [];
      let col = [];
      const cur = new Date(start);
      while (cur <= today) {
        const key = cur.getFullYear() + '-' + String(cur.getMonth() + 1).padStart(2, '0') + '-' +
          String(cur.getDate()).padStart(2, '0');
        const c = map[key] || 0;
        const lv = c === 0 ? 0 : c < 2 ? 1 : c < 5 ? 2 : c < 10 ? 3 : 4;
        col.push({ key, c, lv });
        if (cur.getDay() === 6) { out.push(col); col = []; }
        cur.setDate(cur.getDate() + 1);
      }
      if (col.length) out.push(col);
      return out;
    },
    total() {
      const map = this.items || {};
      return Object.values(map).reduce((a, b) => a + b, 0);
    },
  },
  template: `
    <div>
      <div class="heatmap">
        <div v-for="(w, i) in weeks" :key="i" class="hm-col">
          <div v-for="d in w" :key="d.key" class="hm-cell" :data-lv="d.lv"
               :title="d.key + '：' + d.c + ' 次提交'"></div>
        </div>
      </div>
      <div class="text-xs text-3 mt-2">近半年共 {{ total }} 次提交</div>
    </div>`,
};

/* 数据包查看器：清单 + 单文件预览 + 下载整包。
   后台编辑题目、题目详情页共用，省得两处各写一套、行为还不一致。 */
const DataPackage = {
  props: { problemId: [String, Number], cases: Number, bytes: Number, compact: Boolean },
  data() {
    return { open: false, loading: false, err: '', info: null, cur: '', preview: null, pvLoading: false };
  },
  computed: {
    url() { return Api.fileUrl('/problems/' + this.problemId + '/data'); },
  },
  methods: {
    fmtSize(n) {
      n = Number(n || 0);
      if (n < 1024) return n + ' B';
      if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1048576).toFixed(2) + ' MB';
    },
    dl() { window.open(this.url, '_blank'); },
    async show() {
      this.open = true;
      this.cur = '';
      this.preview = null;
      this.loading = true;
      this.err = '';
      try {
        this.info = await Api.get('/problems/' + this.problemId + '/data/files');
      } catch (e) { this.err = e.message; }
      this.loading = false;
    },
    async peek(f) {
      if (!f.text) return toast('这是二进制文件，下载整包查看', 'err');
      this.cur = f.name;
      this.pvLoading = true;
      this.preview = null;
      try {
        this.preview = await Api.get('/problems/' + this.problemId + '/data/file?name='
          + encodeURIComponent(f.name));
      } catch (e) { toast(e.message, 'err'); }
      this.pvLoading = false;
    },
  },
  template: `
  <div class="flex items-center gap-2" style="flex-wrap:wrap">
    <button class="btn btn-sm" @click="show">查看数据包</button>
    <button class="btn btn-sm" @click="dl">下载 zip</button>
    <span v-if="!compact && cases" class="text-xs text-3">{{ cases }} 组测试点 · {{ fmtSize(bytes) }}</span>
    <modal v-if="open" title="数据包内容" wide scroll-body @close="open = false">
      <div v-if="loading"><loading></loading></div>
      <div v-else-if="err" class="notice notice-warn">{{ err }}</div>
      <template v-else-if="info">
        <div class="flex items-center gap-3 mb-3" style="flex-wrap:wrap">
          <span class="text-sm">共 <b>{{ info.files.length }}</b> 个文件、<b>{{ info.cases }}</b> 组测试点</span>
          <span class="text-xs text-3">压缩包 {{ fmtSize(info.bytes) }} · 解开后 {{ fmtSize(info.unpacked) }}</span>
        </div>
        <div class="data-files">
          <button v-for="f in info.files" :key="f.name" type="button"
                  class="data-file" :class="{ active: cur === f.name }" @click="peek(f)">
            <span class="df-kind" :class="'df-' + f.kind">{{ f.kind === 'in' ? 'IN' : (f.kind === 'out' ? 'OUT' : '·') }}</span>
            <span class="mono df-name">{{ f.name }}</span>
            <span class="df-size">{{ fmtSize(f.size) }}</span>
          </button>
        </div>
        <div v-if="pvLoading" class="text-sm text-3 mt-3">读取中…</div>
        <div v-else-if="preview" class="mt-3">
          <div class="flex items-center gap-2 mb-1">
            <b class="mono text-sm">{{ preview.name }}</b>
            <span class="text-xs text-3">{{ fmtSize(preview.size) }}</span>
            <span v-if="preview.truncated" class="text-xs" style="color:var(--warn)">只显示前 64 KB</span>
          </div>
          <pre class="code-block mono" style="max-height:300px;overflow:auto;white-space:pre-wrap">{{ preview.text }}</pre>
        </div>
        <div v-else class="text-sm text-3 mt-3">点上面任意文件就能看内容；输入输出都是文本，适合直接核对。</div>
      </template>
      <template #foot>
        <button class="btn" @click="open = false">关闭</button>
        <button class="btn btn-primary" @click="dl">下载整包</button>
      </template>
    </modal>
  </div>`,
};

const Modal = {
  // scrollBody：内容很高的弹窗（如权限矩阵），让中间区滚动、头尾固定，
  // 否则保存按钮会被滚到看不见的地方
  props: { title: String, wide: Boolean, scrollBody: Boolean },
  emits: ['close'],  template: `
    <div class="modal-mask" @click.self="$emit('close')">
      <div class="modal" :class="{ 'modal-lg': wide, 'modal-scroll': scrollBody }">
        <div class="modal-head">
          <h3 style="font-size:17px">{{ title }}</h3>
        </div>
        <div class="modal-body"><slot></slot></div>
        <div class="modal-foot"><slot name="foot"></slot></div>
      </div>
    </div>`,
};

const Loading = {
  template: `<div class="empty"><div class="spin" style="font-size:22px">◌</div><div class="mt-2">加载中…</div></div>`,
};

/* ===== js/legal.js ===== */
/* ============================================================
   关于 / 隐私政策 / 用户协议
   ------------------------------------------------------------
   这三个页面是本站的合规底座，不是装饰。定位说明白、数据规则写清楚，
   将来无论谁看到这个站、或者有人来问，都有据可依。

   写作口径（改动前请先读）：
     * 本站是「免费开放的算法练习平台」，不收费、无广告、无会员；
     * 服务可用性必须明说「不保证」，这是运营者的基本自我保护。
   ============================================================ */

/* 页头：三个页面共用，避免每页重复写一遍标题样式 */
const LegalHead = {
  props: { title: String, sub: String, icon: { type: String, default: '' } },
  template: `
    <div class="legal-head">
      <h1 class="legal-title">
        <span v-if="icon" class="legal-icon">{{ icon }}</span>{{ title }}
      </h1>
      <p v-if="sub" class="legal-sub">{{ sub }}</p>
    </div>`,
};

const LegalNav = {
  data() {
    return {
      links: [
        { path: '/about', label: '关于本站' },
        { path: '/privacy', label: '隐私政策' },
        { path: '/terms', label: '用户协议' },
      ],
    };
  },
  computed: {
    current() { return '/' + (location.hash || '#/').replace(/^#\//, '').split('?')[0]; },
  },
  template: `
    <nav class="legal-nav">
      <a v-for="l in links" :key="l.path" :href="'#' + l.path"
         class="legal-nav-link" :class="{ active: current === l.path }">{{ l.label }}</a>
    </nav>`,
};

/* ---------------------------- 关于本站 ---------------------------- */
const AboutView = {
  components: { LegalHead, LegalNav },
  data() {
    return {
      stats: null,
      sponsorUrl: '',
      sponsorText: '',
      // 这些数字从 /api/stats/overview 取，取不到就整块不显示，不硬编造
    };
  },
  async created() {
    try {
      this.stats = await Api.get('/stats/overview');
    } catch (e) {
      this.stats = null;
    }
    // 赞助入口默认关闭：只有管理员在设置里填了链接才显示
    try {
      const m = await Api.get('/meta');
      if (m && m.sponsor) {
        this.sponsorUrl = m.sponsor.url || '';
        this.sponsorText = m.sponsor.text || '';
      }
    } catch (e) { /* 取不到就当没配，页面照常显示 */ }
  },
  template: `
  <div class="legal-wrap">
    <legal-head icon="📘" title="关于本站"
      sub="一个免费开放的算法练习与在线评测平台"></legal-head>
    <legal-nav></legal-nav>

    <div class="card card-pad legal-card">
      <h3 class="legal-h3">这是什么</h3>
      <p>
        YMOJ 是一个面向算法学习者的在线评测系统（Online Judge）。你可以在这里刷题、
        提交代码、参加比赛、写题解、和他人讨论解法。它最初是一个个人的技术练习项目，
        后来逐渐开放给更多人使用。
      </p>

      <h3 class="legal-h3">本站的性质</h3>
      <div class="legal-callout">
        <p><b>完全免费。</b>所有题目、比赛、题解、讨论功能全部开放，不存在任何付费内容。</p>
        <p><b>没有广告。</b>页面里没有广告位、没有第三方推广、没有导流链接。</p>
        <p><b>免费开放。</b>本站不销售任何商品或服务，不提供会员、订阅或付费解锁；站内 Rating、YM 值与投资均为虚拟成长数值，不涉及真实资金。</p>
        <p><b>由个人业余维护。</b>它不是企业产品，没有客服团队，也没有商业承诺。</p>
      </div>

      <h3 class="legal-h3">现在有多少内容</h3>
      <div v-if="stats" class="legal-stats">
        <div class="legal-stat">
          <b>{{ (stats.problems || 0).toLocaleString() }}</b><span>道公开题目</span>
        </div>
        <div class="legal-stat">
          <b>{{ (stats.users || 0).toLocaleString() }}</b><span>位成员</span>
        </div>
        <div class="legal-stat">
          <b>{{ (stats.submissions || 0).toLocaleString() }}</b><span>次提交</span>
        </div>
        <div class="legal-stat">
          <b>{{ (stats.pass_rate || 0) }}%</b><span>通过率</span>
        </div>
      </div>
      <div v-else class="text-3 text-sm">数据加载中…</div>

      <h3 class="legal-h3">技术实现</h3>
      <p>
        后端为纯 Python 标准库实现，数据存储在 SQLite 中；前端使用 Vue 3。
        判题在服务端以子进程方式运行，对 CPU 时间、内存、输出大小做资源限制。
      </p>

      <h3 class="legal-h3">关于判题</h3>
      <p>
        判题沙箱为进程级资源限制，适合算法练习与教学使用，<b>不属于强安全隔离</b>。
        请不要提交任何试图攻击评测环境的代码。
      </p>

      <h3 class="legal-h3">联系与反馈</h3>
      <p>
        站内问题请提交<a href="#/tickets">工单</a>，或使用<a href="#/discuss">讨论区</a>。
        涉及违规内容、账号异常、隐私问题，也走工单，会有人处理。
      </p>

      <!-- 赞助块：仅当管理员配了 site.sponsor_url 才显示。
           文案严格按「自愿赞助」写，不承诺任何功能或权限作为回报。 -->
      <div v-if="sponsorUrl" class="legal-sponsor">
        <div class="legal-sponsor-icon">💛</div>
        <div>
          <b>{{ sponsorText || '支持本站' }}</b>
          <p>
            本站永久免费，所有功能都不需要付费。如果你想支持服务器开销，
            可以自愿赞助，金额随意，不赞助也不影响任何功能的使用。
          </p>
          <a :href="sponsorUrl" target="_blank" rel="noopener noreferrer"
             class="btn btn-sm legal-sponsor-btn">前往赞助 →</a>
        </div>
      </div>

      <h3 class="legal-h3">相关文档</h3>
      <p>
        本站如何收集和使用你的信息，见<a href="#/privacy">隐私政策</a>；
        使用本站需要遵守的规则，见<a href="#/terms">用户协议</a>。
      </p>
    </div>
  </div>`,
};

/* ---------------------------- 隐私政策 ---------------------------- */
const PrivacyView = {
  components: { LegalHead, LegalNav },
  data() {
    return { updated: '2026 年 11 月 8 日' };
  },
  template: `
  <div class="legal-wrap">
    <legal-head icon="🔒" title="隐私政策"
      sub="说明本站收集哪些信息、为什么收集、如何保管"></legal-head>
    <legal-nav></legal-nav>

    <div class="card card-pad legal-card">
      <p class="legal-meta">最近更新：{{ updated }}</p>

      <h3 class="legal-h3">一、我们收集哪些信息</h3>
      <p>本站只收集维持服务运行所必需的信息：</p>
      <table class="legal-table">
        <thead><tr><th>信息</th><th>什么时候产生</th><th>用来做什么</th></tr></thead>
        <tbody>
          <tr><td>用户名</td><td>注册时填写</td><td>标识你的身份，显示在你的提交和发言旁</td></tr>
          <tr><td>密码</td><td>注册时填写</td><td>登录验证。以加盐哈希（scrypt）存储，<b>本站不保存也无法还原明文密码</b></td></tr>
          <tr><td>邮箱</td><td>注册时填写</td><td>发送注册验证码、找回密码。<b>不在任何页面公开展示</b></td></tr>
          <tr><td>昵称、头像、简介</td><td>你主动填写或上传</td><td>在个人主页等处展示，由你自行决定填不填</td></tr>
          <tr><td>提交的代码</td><td>提交题目时</td><td>判题，以及你主动公开时展示</td></tr>
          <tr><td>发言内容</td><td>发帖、题解、私信、工单时</td><td>展示与回复</td></tr>
          <tr><td>登录与操作记录</td><td>使用过程中</td><td>防刷、防撞库、处理违规时的依据</td></tr>
        </tbody>
      </table>

      <h3 class="legal-h3">二、我们不做什么</h3>
      <div class="legal-callout">
        <p>· 不向任何第三方出售、出租或交换你的个人信息。</p>
        <p>· 不在站内投放广告，因此不存在广告商获取你数据的情况。</p>
        <p>· 不接入第三方统计、追踪脚本或用户画像工具。</p>
        <p>· 不要求你提供真实姓名、身份证号、手机号或任何身份证明。</p>
        <p>· 不用你的邮箱发送与本站无关的推广邮件。</p>
      </div>

      <h3 class="legal-h3">三、信息如何保管</h3>
      <p>
        全部数据存储在本站服务器的 SQLite 数据库中。密码使用 scrypt 加盐哈希存储，
        任何人都无法从数据库内容反推出你的密码。
      </p>
      <p>
        管理员在履行职责时可能接触到账号信息，但仅限处理违规、申诉、安全事件所必需的范围，
        相关操作会被记录在审计日志中。
      </p>

      <h3 class="legal-h3">四、哪些内容会被公开</h3>
      <p>请注意区分：</p>
      <ul class="legal-list">
        <li><b>公开</b>：用户名、昵称、头像、简介、公开的提交记录、帖子、题解、比赛排名。</li>
        <li><b>不公开</b>：邮箱、密码、你的私信内容（仅对话双方可见）、工单内容（仅你与处理人可见）。</li>
      </ul>
      <p>
        请不要在昵称、简介、公开帖子中填写你不希望被他人看到的个人信息。
      </p>

      <h3 class="legal-h3">五、Cookie 与本地存储</h3>
      <p>
        本站使用浏览器的本地存储保存登录凭证，用于让你保持登录状态。
        这些数据保存在你自己的浏览器里，不用于追踪你的其他浏览行为。
        退出登录或清除浏览器数据即可删除。
      </p>

      <h3 class="legal-h3">六、未成年人</h3>
      <p>
        本站面向算法学习者，使用者中可能包含未成年人。为此：
      </p>
      <ul class="legal-list">
        <li>不收集手机号、身份证号、真实姓名等敏感身份信息；</li>
        <li>不存在任何付费功能，不涉及未成年人消费；</li>
        <li>不投放广告，不做用户画像；</li>
        <li>未成年人的注册与使用，应当在监护人知情的情况下进行。</li>
      </ul>

      <h3 class="legal-h3">七、你的权利</h3>
      <p>
        你可以随时在<a href="#/settings">账号设置</a>中修改昵称、简介、头像和密码。
        如需删除账号及全部相关数据，请提交<a href="#/tickets">工单</a>说明，我们会处理。
      </p>

      <h3 class="legal-h3">八、数据安全事件</h3>
      <p>
        本站由个人业余维护，会尽力保护数据安全，但无法承诺绝对不出问题。
        如果发生数据泄露，会在站内公告中如实说明影响范围。
      </p>

      <h3 class="legal-h3">九、政策变更</h3>
      <p>
        本政策如有调整，会在站内公告。继续使用本站即视为接受更新后的版本。
      </p>
    </div>
  </div>`,
};

/* ---------------------------- 用户协议 ---------------------------- */
const TermsView = {
  components: { LegalHead, LegalNav },
  data() {
    return { updated: '2026 年 11 月 8 日' };
  },
  template: `
  <div class="legal-wrap">
    <legal-head icon="📜" title="用户协议"
      sub="使用本站需要遵守的规则，以及双方的责任边界"></legal-head>
    <legal-nav></legal-nav>

    <div class="card card-pad legal-card">
      <p class="legal-meta">最近更新：{{ updated }}</p>

      <h3 class="legal-h3">一、服务性质</h3>
      <p>
        YMOJ 是一个<b>免费开放</b>的算法练习与在线评测平台，由个人业余维护。
        本站不提供任何付费服务，不销售商品，不提供会员或订阅。
      </p>
      <p>
        本站是学习工具，不是商业服务。注册或使用本站，意味着你理解并接受这一点。
      </p>

      <h3 class="legal-h3">二、账号</h3>
      <ul class="legal-list">
        <li>请妥善保管自己的账号与密码，不要与他人共用。</li>
        <li>账号是个人使用，请勿批量注册或用于代刷、代做等行为。</li>
        <li>账号被盗用期间产生的行为，本站会结合记录判断，但不承担因此造成的损失。</li>
      </ul>

      <h3 class="legal-h3">三、内容规范</h3>
      <p>在使用讨论区、题解、私信、个人简介、工单等功能时，禁止发布以下内容：</p>
      <ul class="legal-list">
        <li>违反法律法规、危害国家安全或社会公共利益的内容；</li>
        <li>淫秽色情、暴力恐怖、赌博诈骗、毒品及管制物品相关信息；</li>
        <li>侵犯他人著作权、专利权、商标权或商业秘密的内容；</li>
        <li>人身攻击、歧视、骚扰、恶意曝光他人隐私的内容；</li>
        <li>恶意代码、攻击工具、破解方法等可能危害他人系统安全的内容；</li>
        <li>广告、拉人、刷单、引流等与本站学习目的无关的商业信息。</li>
      </ul>
      <p>
        违规内容会被删除，相关账号可能被禁言、限制功能或封禁。
        对处理结果有异议的，可以通过<a href="#/appeal">账号申诉</a>提出。
      </p>

      <h3 class="legal-h3">四、代码与知识产权</h3>
      <p>
        你提交的代码，著作权归你本人所有。请勿提交你无权公开的代码，
        包括他人作品、公司内部代码或受保密协议约束的内容。
      </p>
      <p>
        题目描述为原创或基于公有领域的算法知识撰写。如果你认为站内某道题侵犯了你的权利，
        请提交工单说明，我们核实后会处理。
      </p>

      <h3 class="legal-h3">五、使用边界</h3>
      <ul class="legal-list">
        <li>不得使用脚本、爬虫等方式大量抓取题目内容或他人数据；</li>
        <li>不得对本站发起压力测试、扫描、注入或其他攻击行为；</li>
        <li>不得提交试图突破判题环境限制、读取他人数据或攻击服务器的代码；</li>
        <li>不得利用本站从事任何违法活动。</li>
      </ul>

      <h3 class="legal-h3">六、判题的局限</h3>
      <p>
        判题沙箱采用进程级资源限制（CPU 时间、内存、文件大小），适用于算法练习与教学，
        <b>不等于强安全隔离</b>。请不要在其中运行来路不明的代码。
      </p>
      <p>
        受评测环境影响，判题结果可能存在误差（例如时间波动导致的偶发超时）。
        如认为结果有误，可以减少运行时间后重试，或在讨论区反馈。
      </p>

      <h3 class="legal-h3">七、服务可用性</h3>
      <div class="legal-callout legal-warn">
        <p><b>本站不保证服务持续可用。</b></p>
        <p>
          本站由个人业余维护，可能出现计划外的停机、数据回退或功能调整，
          且无法提前通知。请不要把本站作为唯一的代码保存位置，
          <b>重要代码请自行本地留存</b>。
        </p>
      </div>

      <h3 class="legal-h3">八、免责</h3>
      <p>
        本站按「现状」提供，不对判题结果的绝对正确性、数据的完整性或服务的连续性作出保证。
        因使用或无法使用本站而产生的任何直接或间接损失，维护者不承担责任。
      </p>

      <h3 class="legal-h3">九、协议变更</h3>
      <p>
        本协议如有调整，会在站内公告。变更后继续使用本站，即视为接受更新后的协议。
        如不同意，请停止使用并申请删除账号。
      </p>

      <p class="text-3 text-sm" style="margin-top:20px">
        另请阅读：<a href="#/privacy">隐私政策</a> · <a href="#/about">关于本站</a>
      </p>
    </div>
  </div>`,
};

/* ===== js/views.js ===== */
/* ============================================================
   页面视图 Part 1：首页 / 题目 / 提交
   ============================================================ */

/* ---------------------------- 首页 ---------------------------- */
const HomeView = {
  components: { Sparkline, Donut, Loading, DiffTag },
  data() {
    return {
      loading: true, overview: {}, charts: {}, announcements: [],
      recent: [], topUsers: [], contests: [], daily: null,
    };
  },
  async created() {
    try {
      // 一次拿全首屏数据。公网每个请求都要一次往返，7 个请求并发也只能
      // 排成 2-3 轮（浏览器同域最多 6 连接），合并成 1 个能省掉大半等待。
      let d;
      try {
        d = await Api.get('/home');
      } catch (e) {
        if (e.status !== 404) throw e;
        // 老版本服务端没有 /home：退回逐个拉，功能不受影响
        const [ov, ch, an, subs, rank, cs, ps] = await Promise.all([
          Api.get('/stats/overview'),
          Api.get('/stats/charts'),
          Api.get('/announcements'),
          Api.get('/submissions?size=8'),
          Api.get('/ranking?size=5'),
          Api.get('/contests'),
          Api.get('/problems?size=100'),
        ]);
        d = { overview: ov, charts: ch, announcements: an, submissions: subs,
              ranking: rank, contests: cs, problems: ps };
      }
      this.overview = d.overview || {};
      this.charts = d.charts || {};
      this.announcements = (d.announcements && d.announcements.items) || [];
      this.recent = (d.submissions && d.submissions.items) || [];
      this.topUsers = (d.ranking && d.ranking.items) || [];
      this.contests = ((d.contests && d.contests.items) || []).slice(0, 3);
      // 每日一题：按日期取模，保证同一天所有人看到同一题
      const list = (d.problems && d.problems.items) || [];
      if (list.length) {
        const dt = new Date();
        const seed = dt.getFullYear() * 372 + (dt.getMonth() + 1) * 31 + dt.getDate();
        this.daily = list[seed % list.length];
      }
    } catch (e) { toast(e.message, 'err'); }
    this.loading = false;
  },
  async randomProblem() {
    try {
      const p = await Api.get('/problems/random');
      location.hash = '#/problem/' + p.id;
    } catch (e) { toast(e.message || '随机选题失败', 'err'); }
  },
  computed: {
    langItems() {
      const colors = { cpp: '#4f46e5', c: '#0891b2', python3: '#0d9b63', javascript: '#b45309' };
      return (this.charts.languages || []).map(l => ({
        label: ({ cpp: 'C++', c: 'C', python3: 'Python', javascript: 'JavaScript' })[l.language] || l.language,
        value: l.c, color: colors[l.language] || 'var(--text-3)',
      }));
    },
    statusItems() {
      return (this.charts.statuses || []).slice(0, 5).map(s => ({
        label: statusOf(s.status).label, value: s.c, color: statusOf(s.status).color,
      }));
    },
    activity() {
      const arr = this.charts.activity || [];
      const map = {};
      arr.forEach(a => { map[a.d] = a.c; });
      const out = [];
      const today = new Date();
      for (let i = 13; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const key = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        out.push({ d: key, c: map[key] || 0 });
      }
      return out;
    },
    activityMax() {
      return Math.max(1, ...this.activity.map(a => a.c));
    },
    runningContest() {
      return this.contests.find(c => c.status === 'running') || this.contests.find(c => c.status === 'upcoming');
    },
  },
  methods: {
    fmtTime, timeAgo, statusOf,
    render(t) { return renderMd(t); },
    countdown(c) {
      const now = Math.floor(Date.now() / 1000);
      const target = c.status === 'running' ? c.end_at : c.start_at;
      let s = Math.max(0, target - now);
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60);
      return (d ? d + ' 天 ' : '') + h + ' 时 ' + m + ' 分';
    },
  },
  template: `
  <div>
    <!-- ============ Hero ============ -->
    <section class="hero mb-4">
      <div class="hero-grid">
        <div>
          <div class="hero-eyebrow">
            <span class="live-dot"></span>
            判题服务在线 · 四语言编译器就绪
          </div>
          <h1>写代码，<span class="grad">立刻知道对错</span></h1>
          <p>
            支持 C++17 / C11 / Python 3 / JavaScript 的真实编译运行，逐测试点反馈运行时间与峰值内存。
            从 A+B 到最短路、N 皇后，一条完整的进阶路线在等你。
          </p>
          <div class="hero-actions">
            <a href="#/problems" class="btn btn-primary btn-lg">开始刷题</a>
            <a href="#/contests" class="btn btn-lg">参加比赛</a>
            <a href="#/rank" class="btn btn-ghost btn-lg">Rating →</a>
            <button class="btn btn-ghost btn-lg" @click="randomProblem">随机一题</button>
          </div>
        </div>

        <!-- 模拟判题窗口：纯装饰，让首屏有画面 -->
        <div class="hero-visual" aria-hidden="true">
          <div class="hv-bar">
            <i></i><i></i><i></i>
            <span>solution.cpp</span>
          </div>
          <div class="hv-body">
            <div class="hv-line"><em>1</em><span><span class="hv-kw">#include</span> <span class="hv-str">&lt;bits/stdc++.h&gt;</span></span></div>
            <div class="hv-line"><em>2</em><span><span class="hv-kw">using</span> <span class="hv-kw">namespace</span> std;</span></div>
            <div class="hv-line"><em>3</em><span></span></div>
            <div class="hv-line"><em>4</em><span><span class="hv-kw">int</span> <span class="hv-fn">main</span>() {</span></div>
            <div class="hv-line"><em>5</em><span>  <span class="hv-kw">long long</span> a, b;</span></div>
            <div class="hv-line"><em>6</em><span>  cin &gt;&gt; a &gt;&gt; b;</span></div>
            <div class="hv-line"><em>7</em><span>  cout &lt;&lt; a + b &lt;&lt; <span class="hv-str">"\\n"</span>;</span></div>
            <div class="hv-line"><em>8</em><span>}</span></div>
          </div>
          <div class="hv-verdict">
            <span class="hv-check">
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
                <path d="M1.4 5.2 3.9 7.6 8.6 2.4" stroke="#fff" stroke-width="1.9"
                      stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </span>
            <b>Accepted</b>
            <span>6 / 6 · 12ms · 3.2MB</span>
          </div>
        </div>
      </div>
    </section>

    <!-- ============ 数据概览 ============ -->
    <div class="grid grid-4 mb-4">
      <div class="stat" style="--stat-accent:#4f46e5">
        <div class="stat-label">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M2.5 3.2h11v9.6h-11z" stroke="currentColor" stroke-width="1.3"/><path d="M5 6.4h6M5 9.2h3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
          题目总数
        </div>
        <div class="stat-value">{{ overview.problems || 0 }}<small>题</small></div>
      </div>
      <div class="stat" style="--stat-accent:#0891b2">
        <div class="stat-label">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="5.6" r="2.6" stroke="currentColor" stroke-width="1.3"/><path d="M2.9 13.2c.6-2.4 2.6-3.6 5.1-3.6s4.5 1.2 5.1 3.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
          注册选手
        </div>
        <div class="stat-value">{{ overview.users || 0 }}<small>人</small></div>
      </div>
      <div class="stat" style="--stat-accent:#7c3aed">
        <div class="stat-label">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M8 2.2 13.6 5.3v5.4L8 13.8 2.4 10.7V5.3z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 8.2v5.4" stroke="currentColor" stroke-width="1.3"/></svg>
          累计提交
        </div>
        <div class="stat-value">{{ overview.submissions || 0 }}<small>次</small></div>
      </div>
      <div class="stat" style="--stat-accent:#0d9b63">
        <div class="stat-label">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.3"/><path d="M5.3 8.2 7.2 10 10.9 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          整体通过率
        </div>
        <div class="stat-value">{{ overview.pass_rate || 0 }}<small>%</small></div>
      </div>
    </div>

    <!-- ============ 主内容 ============ -->
    <div class="grid" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start">
      <div class="grid gap-4">
        <!-- 每日一题 -->
        <div v-if="daily" class="card card-hover" style="overflow:hidden">
          <div style="display:flex;align-items:center;gap:16px;padding:18px 20px">
            <div style="width:46px;height:46px;border-radius:13px;background:var(--brand-soft);display:grid;place-items:center;flex:none">
              <svg width="21" height="21" viewBox="0 0 22 22" fill="none">
                <path d="M11 2.6l2.3 5.1 5.6.6-4.2 3.8 1.2 5.5L11 14.9l-4.9 2.7 1.2-5.5L3.1 8.3l5.6-.6z"
                      stroke="var(--brand)" stroke-width="1.5" stroke-linejoin="round"/>
              </svg>
            </div>
            <div style="flex:1;min-width:0">
              <div class="text-xs" style="color:var(--brand);font-weight:750;letter-spacing:.08em">每日一题</div>
              <a :href="'#/problem/' + daily.id"
                 style="display:block;font-size:16px;font-weight:720;margin-top:2px;color:var(--text)"
                 class="truncate">{{ daily.code }} · {{ daily.title }}</a>
              <div class="flex items-center gap-3 mt-2">
                <diff-tag :difficulty="daily.difficulty"></diff-tag>
                <span class="text-xs text-3">{{ daily.total_submissions || 0 }} 次提交 · 通过率 {{ daily.pass_rate || 0 }}%</span>
              </div>
            </div>
            <a :href="'#/problem/' + daily.id" class="btn btn-primary btn-sm" style="flex:none">去挑战</a>
          </div>
        </div>

        <!-- 最近提交 -->
        <div class="card">
          <div class="card-head">
            <div class="card-title">最近提交</div>
            <a href="#/submissions" class="text-xs">全部 →</a>
          </div>
          <div class="table-wrap">
            <table class="tbl compact">
              <thead><tr><th>状态</th><th>题目</th><th>选手</th><th>语言</th><th class="right">用时</th><th class="right">时间</th></tr></thead>
              <tbody>
                <tr v-for="s in recent" :key="s.id">
                  <td><status-badge :status="s.status"></status-badge></td>
                  <td><a :href="'#/problem/' + s.problem_id" class="nowrap">{{ s.code }} {{ s.title }}</a></td>
                  <td class="text-2 nowrap">{{ s.nickname || s.username }}</td>
                  <td class="text-3 mono">{{ s.language }}</td>
                  <td class="right mono num">{{ s.time_used }} ms</td>
                  <td class="right text-3 text-xs nowrap">{{ timeAgo(s.created_at) }}</td>
                </tr>
                <tr v-if="!recent.length"><td colspan="6"><div class="empty">还没有提交记录</div></td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- 活跃度 -->
        <div class="card">
          <div class="card-head">
            <div class="card-title">近两周提交活跃度</div>
            <span class="text-xs text-3">峰值 {{ activityMax }} 次/天</span>
          </div>
          <div class="card-pad">
            <sparkline :data="activity" :height="92"></sparkline>
            <div class="flex text-xs text-3 mt-2" style="justify-content:space-between">
              <span>{{ activity[0] && activity[0].d }}</span>
              <span>今天</span>
            </div>
          </div>
        </div>

        <!-- 公告 -->
        <div class="card">
          <div class="card-head"><div class="card-title">公告</div></div>
          <div>
            <div v-for="a in announcements" :key="a.id" class="list-row" style="align-items:flex-start">
              <div style="flex:1;min-width:0">
                <div style="font-weight:640;font-size:13.5px">{{ a.title }}</div>
                <div class="md text-sm text-2" style="margin-top:3px" v-html="render(a.content)"></div>
              </div>
              <div class="text-xs text-3 nowrap">{{ timeAgo(a.created_at) }}</div>
            </div>
            <div v-if="!announcements.length" class="empty">暂无公告</div>
          </div>
        </div>
      </div>

      <div class="grid gap-4">
        <!-- 进行中的比赛 -->
        <div v-if="runningContest" class="card card-pad" style="position:relative;overflow:hidden">
          <div style="position:absolute;inset:0;background:var(--grad-brand);opacity:.045"></div>
          <div style="position:relative">
            <div class="flex items-center" style="justify-content:space-between">
              <span class="contest-status" :class="'cs-' + runningContest.status">
                {{ runningContest.status === 'running' ? '进行中' : '即将开始' }}
              </span>
              <span class="text-xs text-3">{{ runningContest.rule }} 赛制</span>
            </div>
            <div style="font-size:15.5px;font-weight:720;margin:9px 0 3px">{{ runningContest.title }}</div>
            <div class="text-sm text-2">{{ runningContest.problem_count }} 道题目</div>
            <div class="countdown mt-3" style="font-size:19px">{{ countdown(runningContest) }}</div>
            <div class="text-xs text-3">{{ runningContest.status === 'running' ? '后结束' : '后开赛' }}</div>
            <a :href="'#/contest/' + runningContest.id" class="btn btn-primary btn-sm btn-block mt-3">
              {{ runningContest.status === 'running' ? '进入比赛' : '查看详情' }}
            </a>
          </div>
        </div>

        <!-- 语言分布 -->
        <div class="card card-pad">
          <div class="card-title mb-3">语言分布</div>
          <div class="donut-wrap">
            <donut :items="langItems" :size="110"></donut>
            <div class="legend">
              <div v-for="l in langItems" :key="l.label" class="legend-row">
                <span class="dot" :style="{ background: l.color }"></span>
                <span style="flex:1">{{ l.label }}</span><b>{{ l.value }}</b>
              </div>
              <div v-if="!langItems.length" class="text-3 text-sm">暂无数据</div>
            </div>
          </div>
        </div>

        <!-- 评测结果分布 -->
        <div class="card card-pad">
          <div class="card-title mb-3">评测结果分布</div>
          <div class="bars">
            <div v-for="s in statusItems" :key="s.label" class="bar-row">
              <span class="truncate" style="color:var(--text-2)">{{ s.label }}</span>
              <div class="bar-track">
                <div class="bar-fill"
                     :style="{ width: (s.value / Math.max(1, statusItems[0] ? statusItems[0].value : 1) * 100) + '%', background: s.color }"></div>
              </div>
              <span class="bar-val">{{ s.value }}</span>
            </div>
            <div v-if="!statusItems.length" class="text-3 text-sm">暂无数据</div>
          </div>
        </div>

        <!-- 排行榜 -->
        <div class="card">
          <div class="card-head">
            <div class="card-title">排行榜</div>
            <a href="#/ranking" class="text-xs">更多 →</a>
          </div>
          <div>
            <div v-for="(u, i) in topUsers" :key="u.id" class="list-row">
              <span class="mono" :class="'rank-' + (i + 1)" style="width:20px;font-size:12.5px">{{ i + 1 }}</span>
              <avatar :name="u.nickname || u.username" size="sm" :src="(u || {}).avatar"></avatar>
              <a :href="'#/user/' + u.id" style="flex:1;font-weight:580" class="truncate"><uname :u="u"></uname></a>
              <span class="text-sm text-2 num">{{ u.solved }} 题</span>
            </div>
            <div v-if="!topUsers.length" class="empty">暂无数据</div>
          </div>
        </div>

        <!-- 快捷入口 -->
        <div class="card card-pad">
          <div class="card-title mb-3">快捷入口</div>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:9px">
            <a href="#/problems" class="quick-link">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2.4 3.4h11.2v9.2H2.4z" stroke="currentColor" stroke-width="1.3"/><path d="M4.8 6.4h6.4M4.8 9.2h3.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              题库
            </a>
            <a href="#/contests" class="quick-link">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M5 2.6v3.2a3 3 0 1 0 6 0V2.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M8 8.8v2.4M5.6 13.4h4.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              比赛
            </a>
            <a href="#/ranking" class="quick-link">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2.8 13.2V8.4M8 13.2V3.6M13.2 13.2v-6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              排行
            </a>
            <a href="#/discuss" class="quick-link">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2.6 3.4h10.8v7.2H7.2L4.2 13V10.6H2.6z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
              讨论
            </a>
            <a href="#/contribute" class="quick-link">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10.8 2.6 13.4 5.2 6.2 12.4l-3.4.8.8-3.4z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.4 4l2.6 2.6" stroke="currentColor" stroke-width="1.3"/></svg>
              投稿出题
            </a>
          </div>
        </div>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 题目列表 ---------------------------- */
const ProblemsView = {
  components: { Pager, DiffTag, StatusBadge },
  data() {
    return {
      loading: true, items: [], total: 0, pages: 1, page: 1,
      size: (store.user && store.user.preferences && store.user.preferences.page_size) || 50,
      sort: (store.user && store.user.preferences && store.user.preferences.default_sort) || 'code',
      tags: [], followedTags: [], q: '', difficulty: '', tag: '', status: '', ptype: '', favOnly: false,
      difficulties: DIFF_ORDER.slice(),
      problemTypes: [
        { key: '', label: '全部题型' }, { key: 'standard', label: '标准题' },
        { key: 'interactive', label: '交互题' }, { key: 'function', label: '函数题' },
        { key: 'output_only', label: '提交答案题' }, { key: 'choice', label: '选择题' },
      ],
    };
  },
  async created() {
    await this.load();
    if (store.user) {
      Api.get('/tags/followed').then(d => { this.followedTags = d.items || []; }).catch(() => {});
    }
  },
  methods: {
    async load() {
      this.loading = true;
      const p = new URLSearchParams({ page: this.page, size: this.size });
      if (this.sort && this.sort !== 'code') p.set('sort', this.sort);
      if (this.q) p.set('q', this.q);
      if (this.difficulty) p.set('difficulty', this.difficulty);
      if (this.tag) p.set('tag', this.tag);
      if (this.status) p.set('status', this.status);
      if (this.ptype) p.set('type', this.ptype);
      if (this.favOnly) p.set('favorited', '1');
      try {
        const d = await Api.get('/problems?' + p.toString());
        this.items = d.items; this.total = d.total; this.pages = d.pages; this.tags = d.tags || [];
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    setFilter(k, v) {
      this[k] = (this[k] === v ? '' : v);
      this.page = 1; this.load();
    },
    go(p) { this.page = p; this.load(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    // 回车立刻搜；边打字也边搜（300ms 防抖），不用非得点按钮
    search() { clearTimeout(this._t); this.page = 1; this.load(); },
    onType() {
      clearTimeout(this._t);
      this._t = setTimeout(() => { this.page = 1; this.load(); }, 300);
    },
    diffIdx(d) { return diffIndex(d); },
    async randomProblem() {
      try {
        const p = await Api.get('/problems/random');
        location.hash = '#/problem/' + p.id;
      } catch (e) { toast(e.message || '随机选题失败', 'err'); }
    },
    async toggleFav(p) {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        if (p.favorited) {
          await Api.del('/favorites/' + p.id);
          p.favorited = false;
          if (this.favOnly) this.load();
        } else {
          await Api.post('/favorites', { problem_id: p.id });
          p.favorited = true;
        }
        toast(p.favorited ? '已收藏' : '已取消收藏');
      } catch (e) { toast(e.message || '失败', 'err'); }
    },

  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">题库</h1>
        <div class="page-sub">共 {{ total }} 道题目，按难度循序渐进</div>
      </div>
      <div class="flex gap-2">
        <input class="input" style="width:240px" v-model="q" @keyup.enter="search"
               @input="onType" placeholder="搜索题目名称或编号…">
        <button class="btn" @click="search">搜索</button>
        <button class="btn" @click="randomProblem">随机一题</button>
        <a v-if="store.user" class="btn" href="#/contribute">我的投稿</a>
        <a class="btn btn-primary" href="#/contribute">投稿题目</a>
      </div>
    </div>

    <div class="card mb-4" style="padding:14px 18px">
      <div class="flex gap-2 wrap" style="flex-wrap:wrap;align-items:center">
        <span class="text-xs text-3" style="font-weight:650;min-width:32px">难度</span>
        <span class="chip" :class="{ active: !difficulty }" @click="difficulty='';page=1;load()">全部</span>
        <span v-for="d in difficulties" :key="d" class="chip" :class="{ active: difficulty === d }"
              @click="setFilter('difficulty', d)">{{ d }}</span>
      </div>
      <div class="flex gap-2 mt-3" style="flex-wrap:wrap;align-items:center">
        <span class="text-xs text-3" style="font-weight:650;min-width:32px">状态</span>
        <span class="chip" :class="{ active: !status }" @click="status='';page=1;load()">全部</span>
        <span class="chip" :class="{ active: status === 'solved' }" @click="setFilter('status','solved')">已通过</span>
        <span class="chip" :class="{ active: status === 'todo' }" @click="setFilter('status','todo')">未通过</span>
        <span style="width:1px;height:18px;background:var(--border);margin:0 6px"></span>
        <span class="text-xs text-3" style="font-weight:650">标签</span>
        <span class="chip" :class="{ active: !tag }" @click="tag='';page=1;load()">全部</span>
        <span v-for="t in tags.slice(0, 14)" :key="t.name" class="chip" :class="{ active: tag === t.name }"
              @click="setFilter('tag', t.name)">{{ t.name }} <span style="opacity:.55">{{ t.count }}</span></span>
        <a href="#/tags" class="link text-xs" style="margin-left:4px">标签广场 →</a>
      </div>
      <div v-if="followedTags.length" class="flex gap-2 mt-3" style="flex-wrap:wrap;align-items:center">
        <span class="text-xs text-3" style="font-weight:650;min-width:32px">关注</span>
        <span v-for="t in followedTags" :key="t.id" class="chip" :class="{ active: tag === t.name }"
              @click="setFilter('tag', t.name)">{{ t.name }}</span>
      </div>
      <div class="flex gap-2 mt-3" style="flex-wrap:wrap;align-items:center">
        <span class="text-xs text-3" style="font-weight:650;min-width:32px">题型</span>
        <select class="input" style="width:auto" v-model="ptype" @change="page=1;load()">
          <option v-for="t in problemTypes" :key="t.key" :value="t.key">{{ t.label }}</option>
        </select>
        <span style="width:1px;height:18px;background:var(--border);margin:0 6px"></span>
        <span v-if="store.user" class="chip" :class="{ active: favOnly }" @click="favOnly=!favOnly;page=1;load()">☆ 只看收藏</span>
        <select class="input" style="width:auto;margin-left:auto" v-model="sort" @change="page=1;load()">
          <option value="code">按题号</option>
          <option value="difficulty">按难度</option>
          <option value="pass_rate">按通过率</option>
          <option value="submissions">按提交数</option>
        </select>
        <a href="#/favorites" class="link">我的收藏 →</a>
      </div>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th style="width:44px"></th>
              <th style="width:40px">☆</th>
              <th style="width:90px">编号</th>
              <th>题目</th>
              <th style="width:130px">难度</th>
              <th style="width:200px">标签</th>
              <th style="width:90px" class="right">通过率</th>
              <th style="width:80px" class="right">提交</th>
              <th v-if="can('problem.edit')" style="width:78px" class="right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in items" :key="p.id">
              <td>
                <span v-if="p.solved" style="color:var(--ok);font-weight:700" title="已通过">✓</span>
                <span v-else style="color:var(--border-strong)">○</span>
              </td>
              <td>
                <button class="btn btn-ghost btn-sm" style="padding:2px 6px"
                        :title="p.favorited ? '取消收藏' : '收藏题目'"
                        @click="toggleFav(p)">{{ p.favorited ? '★' : '☆' }}</button>
              </td>
              <td class="mono text-3">{{ p.code }}</td>
              <td><a :href="'#/problem/' + p.id" style="font-weight:600;font-size:14px">{{ p.title }}</a></td>
              <td><diff-tag :difficulty="p.difficulty"></diff-tag></td>
              <td>
                <span v-for="t in p.tags.slice(0,3)" :key="t" class="tag" style="margin-right:4px">{{ t }}</span>
              </td>
              <td class="right num" :style="{ color: p.pass_rate >= 50 ? 'var(--ok)' : 'var(--text-2)' }">{{ p.pass_rate }}%</td>
              <td class="right num text-2">{{ p.total_submissions }}</td>
              <!-- 有「编辑题目」权限时直接在列表里给个入口，不用先点进题目 -->
              <td v-if="can('problem.edit')" class="right">
                <a class="btn btn-sm" :href="'#/admin?tab=problems&edit=' + p.id">编辑</a>
              </td>
            </tr>
            <tr v-if="!items.length && !loading">
              <td :colspan="can('problem.edit') ? 9 : 8"><div class="empty">没有符合条件的题目</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <pager :page="page" :pages="pages" :total="total" :size="size" jump
             @go="go"></pager>
    </div>
    </modal>
  </div>`,
};

/* ---------------------------- 题目详情 ---------------------------- */
const ProblemView = {
  components: { Pager, DiffTag, StatusBadge, MdView, CodeEditor },
  props: { id: [String, Number] },
  data() {
    return {
      loading: true, p: null, tab: 'desc',
      lang: LS.get('oj_lang', 'cpp'),
      code: LS.get('oj_draft_' + this.id, ''),
      languages: [], submitting: false,
      subs: [], subsTotal: 0, subsPage: 1, subsPages: 1,
      posts: [], postsTotal: 0, postPage: 1, postPages: 1,
      solutions: [], solModal: false, newPost: false, form: { title: '', content: '' },
      pollTimer: null,
      // 「更多」下拉：管理测试数据、上下架、删除都收进来，页头不至于堆一排按钮
      more: false,
    };
  },
  async created() {
    const meta = await Api.get('/meta').catch(() => ({}));
    this.languages = meta.languages || [];
    await this.load();
    this.loadSubs();
    this.loadPosts();
    this.loadSolutions();
  },
  beforeUnmount() { if (this.pollTimer) clearInterval(this.pollTimer); },
  computed: {
    // 出题人 / 管理员才在题目页看到管理入口；普通成员看到的仍是纯做题界面
    canManage() {
      return this.p && (this.p.can_edit || this.p.can_publish || this.p.can_delete
        || this.p.is_author || this.p.can_edit_visibility);
    },
  },
  watch: {
    code(v) { LS.set('oj_draft_' + this.id, v); },
    lang(v) { LS.set('oj_lang', v); },
  },
  methods: {
    timeAgo, fmtTime, statusOf,
    async load() {
      this.loading = true;
      try {
        this.p = await Api.get('/problems/' + this.id);
        document.title = this.p.code + ' ' + this.p.title + ' · YMOJ';
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async loadSubs() {
      try {
        const d = await Api.get('/submissions?problem_id=' + this.id + '&size=10&page=' + this.subsPage);
        this.subs = d.items; this.subsPages = d.pages; this.subsTotal = d.total;
      } catch (e) { /* ignore */ }
    },
    async loadPosts() {
      try {
        const d = await Api.get('/posts?problem_id=' + this.id + '&size=10&page=' + this.postPage);
        this.posts = d.items; this.postPages = d.pages; this.postsTotal = d.total;
      } catch (e) { /* ignore */ }
    },
    async loadSolutions() {
      try {
        const d = await Api.get('/solutions?problem_id=' + this.id);
        this.solutions = d.items;
      } catch (e) { /* ignore */ }
    },
    async submit() {
      if (!store.user) return toast('请先登录', 'err');
      if (!this.code.trim()) return toast('代码不能为空', 'err');
      this.submitting = true;
      try {
        const r = await Api.post('/submissions', {
          problem_id: Number(this.id), language: this.lang, code: this.code,
        });
        toast('已提交，正在评测…', 'ok');
        location.hash = '#/submission/' + r.id;
      } catch (e) { toast(e.message, 'err'); }
      this.submitting = false;
    },
    async createPost() {
      if (!store.user) return toast('请先登录', 'err');
      try {
        await Api.post('/posts', {
          problem_id: Number(this.id), title: this.form.title, content: this.form.content,
        });
        this.newPost = false; this.form = { title: '', content: '' };
        toast('发布成功', 'ok');
        this.postPage = 1; this.loadPosts();
      } catch (e) { toast(e.message, 'err'); }
    },
    async createSolution() {
      if (!store.user) return toast('请先登录', 'err');
      if (!this.form.title.trim() || !this.form.content.trim())
        return toast('标题和内容都要填', 'err');
      try {
        const d = await Api.post('/solutions', {
          problem_id: Number(this.id), title: this.form.title, content: this.form.content,
        });
        this.solModal = false; this.form = { title: '', content: '' };
        // 待审的稿子不会出现在列表里，得说清楚，否则用户以为发布失败了
        toast(d.audit === 'pending'
          ? '题解已提交，审核通过后会显示在这里'
          : '题解已发布', 'ok');
        this.loadSolutions();
      } catch (e) { toast(e.message, 'err'); }
    },
    copy(text) {
      navigator.clipboard.writeText(text).then(() => toast('已复制', 'ok'));
    },
    // 题目页里的快捷投票：改完直接用返回值刷新，不重新拉整个列表
    async vote(s, val) {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        const d = await Api.post('/solutions/' + s.id + '/vote', { value: val });
        s.likes = d.likes; s.dislikes = d.dislikes; s.my_vote = d.my_vote;
      } catch (e) { toast(e.message, 'err'); }
    },
    // ------------------------- 题目内的管理动作
    async toggleVisible() {
      this.more = false;
      if (!this.p.visible && !this.p.can_publish) {
        // 没有上下架权限的作者：只能去提「题目上线」工单
        if (confirm('要出现在题库列表里，需要提交「题目上线」工单由题目管理员审核。\n现在去提交？')) {
          location.hash = '#/contribute?tab=probreq&pid=' + this.p.id;
        }
        return;
      }
      const next = this.p.visible ? 0 : 1;
      try {
        await Api.put('/problems/' + this.p.id, { visible: next });
        this.p.visible = next;
        toast(next ? '题目已进入主库，题库里能看到了' : '题目已移出主库', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    async toggleVisibility() {
      this.more = false;
      const next = this.p.visibility === 'public' ? 'hidden' : 'public';
      try {
        await Api.post('/problems/' + this.p.id + '/visibility', { visibility: next });
        this.p.visibility = next;
        toast(next === 'public'
          ? '已设为公开：拿到链接的人可以打开和提交（仍不会出现在题库列表）'
          : '已设为隐藏：只有你和题目管理员能看到', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    async removeProblem() {
      this.more = false;
      if (!confirm('确定删除题目 ' + this.p.code + '「' + this.p.title + '」？\n'
                   + '题面、测试数据与全部提交记录会一起删除，不可恢复。')) return;
      try {
        await Api.del('/problems/' + this.p.id);
        toast('已删除', 'ok');
        location.hash = '#/problems';
      } catch (e) { toast(e.message, 'err'); }
    },
    async toggleFav() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        if (this.p.favorited) {
          await Api.del('/favorites/' + this.p.id);
          this.p.favorited = false;
        } else {
          await Api.post('/favorites', { problem_id: this.p.id });
          this.p.favorited = true;
        }
        toast(this.p.favorited ? '已收藏' : '已取消收藏', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    copyLink() {
      this.more = false;
      const url = location.origin + location.pathname + '#/problem/' + this.p.id;
      navigator.clipboard.writeText(url)
        .then(() => toast('题目链接已复制', 'ok'))
        .catch(() => toast('复制失败，请手动复制地址栏', 'err'));
    },
    goSubs(p) { this.subsPage = p; this.loadSubs(); },
    goPosts(p) { this.postPage = p; this.loadPosts(); },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="p">
    <div class="flex items-center gap-2 mb-3 text-sm text-3">
      <a href="#/problems">题库</a><span>/</span><span class="mono">{{ p.code }}</span>
    </div>

    <div class="problem-layout">
      <div class="card" style="min-width:0">
        <div class="card-pad" style="border-bottom:1px solid var(--border)">
          <div class="problem-head mb-2">
            <span class="mono text-3">{{ p.code }}</span>
            <h1 class="problem-title">{{ p.title }}</h1>
            <diff-tag :difficulty="p.difficulty"></diff-tag>
            <span v-if="p.problem_type && p.problem_type !== 'standard'" class="badge info">{{ problemTypeName(p.problem_type) }}</span>
            <button class="btn btn-sm" style="margin-left:auto"
                    :title="p.favorited ? '取消收藏' : '收藏这道题'"
                    @click="toggleFav">{{ p.favorited ? '★ 已收藏' : '☆ 收藏' }}</button>
            <span v-if="p.solved" class="badge ac">已通过</span>
            <span v-if="!p.visible && p.visibility === 'hidden'" class="badge pending"
                  title="隐藏题目：只有你和题目管理员能看到，别人拿到链接也打不开">隐藏</span>
            <span v-else-if="!p.visible" class="badge info"
                  title="公开但未上架：拿到链接的人可以打开，但不会出现在题库列表里">私有公开</span>
            <div v-if="p.can_edit || p.can_publish || p.is_author" class="pb-actions">
              <a v-if="p.can_edit" class="btn btn-sm btn-primary"
                 :href="'#/problem/' + p.id + '/edit'">编辑题目</a>
              <div class="pb-more">
                <button class="btn btn-sm" @click="more = !more">更多 ▾</button>
                <div v-if="more" class="pb-menu-mask" @click="more = false"></div>
                <div v-if="more" class="pb-menu">
                  <a v-if="p.can_edit" :href="'#/problem/' + p.id + '/edit'">编辑题面 / 测试数据</a>
                  <button type="button" @click="copyLink">复制题目链接</button>
                  <button v-if="p.can_edit_visibility" type="button" @click="toggleVisibility">
                    {{ p.visibility === 'public' ? '设为隐藏（仅自己可见）' : '设为公开（链接可见）' }}
                  </button>
                  <button v-if="p.can_publish" type="button" @click="toggleVisible">
                    {{ p.visible ? '下架（移出题库）' : '申请上架 / 直接上架' }}
                  </button>
                  <button v-if="p.can_delete || (p.is_author && !p.visible)" type="button" class="danger"
                          @click="removeProblem">删除题目</button>
                </div>
              </div>
            </div>
          </div>
          <div class="meta-row">
            <span class="meta-item">时间限制 <b>{{ p.time_limit }} ms</b></span>
            <span class="meta-item">内存限制 <b>{{ p.memory_limit }} MB</b></span>
            <span class="meta-item">通过率 <b>{{ p.pass_rate }}%</b></span>
            <span class="meta-item">提交 <b>{{ p.total_submissions }}</b></span>
            <span class="meta-item prob-author" title="传题人">
              <span class="prob-author-k">传题人</span>
              <a v-if="p.author_id" class="prob-author-v" :href="'#/user/' + p.author_id">{{ p.author_display || '匿名' }}</a>
              <b v-else class="prob-author-v">系统</b>
            </span>
            <span v-if="p.compare_mode && p.compare_mode !== 'exact'" class="meta-item" style="color:var(--brand)">{{ compareModeName(p.compare_mode) }}<template v-if="p.partial"> · 部分分</template></span>
          </div>
        </div>

        <div class="tabs">
          <button class="tab" :class="{ on: tab === 'desc' }" @click="tab = 'desc'">题目描述</button>
          <button class="tab" :class="{ on: tab === 'code' }" @click="tab = 'code'">提交代码</button>
          <button class="tab" :class="{ on: tab === 'subs' }" @click="tab = 'subs'; loadSubs()">
            提交记录 <span class="tab-badge">{{ subsTotal }}</span>
          </button>
          <button class="tab" :class="{ on: tab === 'discuss' }" @click="tab = 'discuss'; loadPosts()">
            讨论 <span class="tab-badge">{{ postsTotal }}</span>
          </button>
          <button class="tab" :class="{ on: tab === 'sol' }" @click="tab = 'sol'; loadSolutions()">
            题解 <span class="tab-badge">{{ solutions.length }}</span>
          </button>
        </div>

        <!-- 描述 -->
        <div v-if="tab === 'desc'" class="card-pad">
          <md-view :text="p.description"></md-view>

          <h3 style="font-size:15px;margin:22px 0 10px">输入格式</h3>
          <md-view :text="p.input_format"></md-view>

          <h3 style="font-size:15px;margin:22px 0 10px">输出格式</h3>
          <md-view :text="p.output_format"></md-view>

          <template v-if="p.samples && p.samples.length">
            <h3 style="font-size:15px;margin:22px 0 10px">样例</h3>
            <div v-for="(s, i) in p.samples" :key="i" class="sample">
              <div class="sample-head">
                <span>样例 #{{ i + 1 }}</span>
                <button class="copy-btn" @click="copy('输入：\\n' + s.input + '\\n输出：\\n' + s.output)">复制</button>
              </div>
              <div class="sample-body">
                <div class="sample-col">
                  <div class="sample-label">输入</div>
                  <pre>{{ s.input }}</pre>
                </div>
                <div class="sample-col">
                  <div class="sample-label">输出</div>
                  <pre>{{ s.output }}</pre>
                </div>
              </div>
            </div>
          </template>

          <template v-if="p.hint">
            <h3 style="font-size:15px;margin:22px 0 10px">提示</h3>
            <md-view :text="p.hint"></md-view>
          </template>

          <!-- 有「查看测试数据」权限的人（出题人 / 管理员）能直接看清单和下载整包 -->
          <template v-if="p.can_view_data">
            <h3 style="font-size:15px;margin:22px 0 10px">测试数据</h3>
            <div class="text-xs text-3 mb-2">
              共 {{ p.data_cases }} 组测试点。只有具备「查看测试数据」权限的人能看到这一块。
            </div>
            <data-package :problem-id="p.id" :cases="p.data_cases" :bytes="p.data_bytes"></data-package>
          </template>

          <review-panel :pid="p.id"></review-panel>

          <div class="flex gap-2 mt-4" style="border-top:1px solid var(--border);padding-top:14px">
            <a v-if="p.prev_id" :href="'#/problem/' + p.prev_id" class="btn btn-sm">← 上一题</a>
            <a v-if="p.next_id" :href="'#/problem/' + p.next_id" class="btn btn-sm ml-auto">下一题 →</a>
          </div>
        </div>

        <!-- 提交代码 -->
        <div v-else-if="tab === 'code'" class="card-pad">
          <code-editor v-model="code" :language="lang" :languages="languages"
                       @update:language="lang = $event" @submit="submit" :submitting="submitting"></code-editor>
          <div class="flex gap-2 mt-3 items-center">
            <button class="btn btn-primary btn-lg" @click="submit" :disabled="submitting">
              {{ submitting ? '提交中…' : '提交评测' }}
            </button>
            <span class="text-sm text-3" v-if="!store.user">登录后即可提交</span>
          </div>
        </div>

        <!-- 提交记录 -->
        <div v-else-if="tab === 'subs'">
          <div class="table-wrap">
            <table class="tbl compact">
              <thead><tr><th>状态</th><th>选手</th><th>语言</th><th class="right">用时</th><th class="right">内存</th><th class="right">提交时间</th></tr></thead>
              <tbody>
                <tr v-for="s in subs" :key="s.id">
                  <td><a :href="'#/submission/' + s.id"><status-badge :status="s.status"></status-badge></a></td>
                  <td class="text-2">{{ s.nickname || s.username }}</td>
                  <td class="text-3 mono">{{ s.language }}</td>
                  <td class="right mono num">{{ s.time_used }} ms</td>
                  <td class="right mono num">{{ s.memory_used }} MB</td>
                  <td class="right text-3 text-xs">{{ fmtTime(s.created_at) }}</td>
                </tr>
                <tr v-if="!subs.length"><td colspan="6"><div class="empty">还没有人提交这道题</div></td></tr>
              </tbody>
            </table>
          </div>
          <pager :page="subsPage" :pages="subsPages" @go="goSubs"></pager>
        </div>

        <!-- 讨论 -->
        <div v-else-if="tab === 'discuss'">
          <div style="padding:12px 20px;border-bottom:1px solid var(--border)" class="flex items-center">
            <span class="text-sm text-2">共 {{ postsTotal }} 个讨论</span>
            <button class="btn btn-sm btn-primary ml-auto" @click="newPost = true; form = {title:'',content:''}">发起讨论</button>
          </div>
          <div>
            <div v-for="po in posts" :key="po.id" class="post-item">
              <div class="post-main">
                <a :href="'#/post/' + po.id" class="post-title">{{ po.title }}</a>
                <div class="post-meta">
                  <uname :u="po"></uname>
                  <span>{{ timeAgo(po.created_at) }}</span>
                </div>
              </div>
              <div class="post-count"><b>{{ po.replies }}</b>回复</div>
            </div>
            <div v-if="!posts.length" class="empty">
              <div class="empty-icon">💬</div>还没有讨论，来提出第一个问题吧
            </div>
          </div>
          <pager :page="postPage" :pages="postPages" @go="goPosts"></pager>
        </div>

        <!-- 题解 -->
        <div v-else-if="tab === 'sol'">
          <div style="padding:12px 20px;border-bottom:1px solid var(--border)" class="flex items-center">
            <span class="text-sm text-2">共 {{ solutions.length }} 篇题解</span>
            <button class="btn btn-sm ml-auto" @click="solModal = true; form = {title:'',content:''}">写题解</button>
          </div>
          <div>
            <a v-for="s in solutions" :key="s.id" :href="'#/solution/' + s.id" class="sol-row">
              <div class="sol-row-main">
                <div class="flex items-center gap-2" style="flex-wrap:wrap">
                  <span v-if="s.pinned" class="sol-pin" title="题解管理员置顶">置顶</span>
                  <span style="font-weight:640;font-size:14px">{{ s.title }}</span>
                  <span v-if="s.audit !== 'approved'" class="ct-state"
                        :class="s.audit === 'pending' ? 'st-pending' : 'st-rejected'">
                    {{ s.audit === 'pending' ? '待审核' : '已驳回' }}
                  </span>
                </div>
                <div class="post-meta">
                  <uname :u="s"></uname>
                  <span>{{ timeAgo(s.created_at) }}</span>
                </div>
              </div>
              <div class="sol-votes" @click.prevent.stop>
                <button class="sol-vote" :class="{ on: s.my_vote === 1 }"
                        :disabled="!store.user || s.is_author"
                        :title="s.is_author ? '不能给自己的题解投票' : '有帮助'"
                        @click="vote(s, 1)">▲ {{ s.likes }}</button>
                <button class="sol-vote" :class="{ on: s.my_vote === -1 }"
                        :disabled="!store.user || s.is_author"
                        :title="s.is_author ? '不能给自己的题解投票' : '没帮助'"
                        @click="vote(s, -1)">▼ {{ s.dislikes }}</button>
              </div>
            </a>
            <div v-if="!solutions.length" class="empty">
              还没有公开的题解。你的题解会先经过审核，通过后出现在这里。
            </div>
          </div>
        </div>
      </div>

      <!-- 侧栏 -->
      <aside class="problem-side">
        <div class="card card-pad">
          <div class="text-xs text-3" style="font-weight:650;letter-spacing:.05em;text-transform:uppercase">我的进度</div>
          <div class="flex items-center gap-3 mt-3">
            <span class="badge" :class="p.solved ? 'ac' : (p.attempted ? 'wa' : 'ce')" style="height:26px;font-size:12px">
              {{ p.solved ? '已通过' : (p.attempted ? '尝试过' : '未尝试') }}
            </span>
          </div>
          <div v-if="p.my_best" class="text-sm text-2 mt-3">
            最佳记录：<b class="mono">{{ p.my_best.time_used }} ms</b> / <b class="mono">{{ p.my_best.memory_used }} MB</b>
          </div>
          <button class="btn btn-primary btn-block mt-3" @click="tab = 'code'">写代码提交</button>
        </div>

        <div class="card card-pad">
          <div class="text-xs text-3" style="font-weight:650;letter-spacing:.05em;text-transform:uppercase;margin-bottom:10px">题目信息</div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">语言</span><span class="text-sm">{{ languages.find(l => l.key === lang) ? languages.find(l => l.key === lang).name : lang }}</span>
          </div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">时间限制</span><span class="text-sm mono">{{ p.time_limit }} ms</span>
          </div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">内存限制</span><span class="text-sm mono">{{ p.memory_limit }} MB</span>
          </div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">判题模式</span><span class="text-sm">{{ compareModeName(p.compare_mode) }}{{ p.partial ? ' · 部分分' : '' }}</span>
          </div>
          <div style="border-top:1px solid var(--border);margin-top:8px;padding-top:8px">
            <tag-panel :problem="p"></tag-panel>
          </div>
        </div>

        <div class="card card-pad">
          <div class="text-xs text-3" style="font-weight:650;letter-spacing:.05em;text-transform:uppercase;margin-bottom:8px">小提示</div>
          <div class="text-sm text-2" style="line-height:1.7">
            代码会自动保存到本地草稿，切换题目不会丢失。按 <kbd class="mono">Ctrl</kbd> + <kbd class="mono">Enter</kbd> 快速提交。
          </div>
        </div>
      </aside>
    </div>

    <!-- 发帖 -->
    <modal v-if="newPost" title="发起讨论" @close="newPost = false">
      <div class="field">
        <label class="label">标题</label>
        <input class="input" v-model="form.title" placeholder="一句话描述你的问题">
      </div>
      <div class="field">
        <label class="label">内容（支持 Markdown）</label>
        <textarea class="textarea" rows="7" v-model="form.content" placeholder="详细描述你的思路、卡住的地方，或贴出代码…"></textarea>
      </div>
      <template #foot>
        <button class="btn" @click="newPost = false">取消</button>
        <button class="btn btn-primary" @click="createPost">发布</button>
      </template>
    </modal>

    <!-- 写题解 -->
    <modal v-if="solModal" title="写题解" @close="solModal = false">
      <div class="field">
        <label class="label">标题</label>
        <input class="input" v-model="form.title" placeholder="例如：LIS 的 O(n log n) 做法">
      </div>
      <div class="field">
        <label class="label">内容（支持 Markdown 与代码块）</label>
        <textarea class="textarea" rows="10" v-model="form.content" placeholder="思路、复杂度分析、代码…"></textarea>
      </div>
      <template #foot>
        <button class="btn" @click="solModal = false">取消</button>
        <button class="btn btn-primary" @click="createSolution">发布</button>
      </template>
    </modal>
  </div>`,
};

/* ---------------------------- 独立提交页 ---------------------------- */
const SubmitView = {
  components: { CodeEditor },
  data() {
    return {
      problems: [], pid: '', lang: LS.get('oj_lang', 'cpp'),
      languages: [], code: LS.get('oj_draft_new', ''), submitting: false,
    };
  },
  async created() {
    try {
      const [d, meta] = await Promise.all([Api.get('/problems?size=100'), Api.get('/meta')]);
      this.problems = d.items;
      this.languages = meta.languages || [];
      const h = location.hash.match(/pid=(\d+)/);
      if (h) this.pid = h[1];
      else if (this.problems.length) this.pid = String(this.problems[0].id);
    } catch (e) { toast(e.message, 'err'); }
  },
  watch: {
    code(v) { LS.set('oj_draft_new', v); },
    lang(v) { LS.set('oj_lang', v); },
  },
  methods: {
    async submit() {
      if (!store.user) return toast('请先登录', 'err');
      if (!this.pid) return toast('请选择题目', 'err');
      if (!this.code.trim()) return toast('代码不能为空', 'err');
      this.submitting = true;
      try {
        const r = await Api.post('/submissions', {
          problem_id: Number(this.pid), language: this.lang, code: this.code,
        });
        toast('已提交', 'ok');
        location.hash = '#/submission/' + r.id;
      } catch (e) { toast(e.message, 'err'); }
      this.submitting = false;
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">提交代码</h1>
        <div class="page-sub">选择题目与语言，粘贴代码后提交评测</div>
      </div>
    </div>
    <div class="card card-pad mb-4">
      <div class="flex gap-3" style="align-items:flex-end;flex-wrap:wrap">
        <div style="flex:1;min-width:260px">
          <label class="label">题目</label>
          <select class="select" v-model="pid">
            <option v-for="p in problems" :key="p.id" :value="String(p.id)">
              {{ p.code }} · {{ p.title }}（{{ p.difficulty }}）
            </option>
          </select>
        </div>
        <a v-if="pid" :href="'#/problem/' + pid" class="btn">查看题目</a>
      </div>
    </div>
    <code-editor v-model="code" :language="lang" :languages="languages"
                 @update:language="lang = $event" @submit="submit" :submitting="submitting" height="480px"></code-editor>
    <div class="flex gap-2 mt-3 items-center">
      <button class="btn btn-primary btn-lg" @click="submit" :disabled="submitting">
        {{ submitting ? '提交中…' : '提交评测' }}
      </button>
      <span class="text-sm text-3">{{ store.user ? '' : '请先登录' }}</span>
    </div>
  </div>`,
};

/* ---------------------------- 提交列表 ---------------------------- */
const SubmissionsView = {
  components: { Pager, StatusBadge },
  props: { mode: String },
  data() {
    return {
      loading: true, items: [], total: 0, pages: 1, page: 1,
      status: '', language: '', username: '', filters: [],
    };
  },
  async created() {
    const meta = await Api.get('/meta').catch(() => ({}));
    this.filters = meta.languages || [];
    if (this.mode === 'my' && store.user) this.username = store.user.username;
    this.load();
  },
  watch: { mode() { this.username = this.mode === 'my' && store.user ? store.user.username : ''; this.page = 1; this.load(); } },
  methods: {
    fmtTime, timeAgo,
    async load() {
      this.loading = true;
      const p = new URLSearchParams({ page: this.page, size: 25 });
      if (this.status) p.set('status', this.status);
      if (this.language) p.set('language', this.language);
      if (this.username) p.set('username', this.username);
      try {
        const d = await Api.get('/submissions?' + p.toString());
        this.items = d.items; this.total = d.total; this.pages = d.pages;
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    apply() { this.page = 1; this.load(); },
    go(p) { this.page = p; this.load(); },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">{{ mode === 'my' ? '我的提交' : '提交记录' }}</h1>
        <div class="page-sub">共 {{ total }} 条记录</div>
      </div>
    </div>
    <div class="card mb-4" style="padding:14px 18px">
      <div class="flex gap-2" style="flex-wrap:wrap">
        <select class="select" style="width:160px" v-model="status" @change="apply">
          <option value="">全部状态</option>
          <option value="Accepted">答案正确</option>
          <option value="Wrong Answer">答案错误</option>
          <option value="Time Limit Exceeded">时间超限</option>
          <option value="Memory Limit Exceeded">内存超限</option>
          <option value="Runtime Error">运行错误</option>
          <option value="Compile Error">编译错误</option>
        </select>
        <select class="select" style="width:170px" v-model="language" @change="apply">
          <option value="">全部语言</option>
          <option v-for="l in filters" :key="l.key" :value="l.key">{{ l.name }}</option>
        </select>
        <input class="input" style="width:180px" v-model="username" @keyup.enter="apply" placeholder="筛选用户名…">
        <button class="btn" @click="apply">筛选</button>
      </div>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table class="tbl compact">
          <thead>
            <tr>
              <th style="width:64px">#</th><th>状态</th><th>题目</th><th>选手</th>
              <th>语言</th><th class="right">用时</th><th class="right">内存</th><th class="right">提交时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in items" :key="s.id">
              <td class="mono text-3">{{ s.id }}</td>
              <td><a :href="'#/submission/' + s.id"><status-badge :status="s.status"></status-badge></a></td>
              <td class="truncate" style="max-width:260px">
                <a :href="'#/problem/' + s.problem_id">{{ s.code }} {{ s.title }}</a>
              </td>
              <td><a :href="'#/user/' + s.user_id" class="text-2">{{ s.nickname || s.username }}</a></td>
              <td class="text-3 mono">{{ s.language }}</td>
              <td class="right mono num">{{ s.time_used }} ms</td>
              <td class="right mono num">{{ s.memory_used }} MB</td>
              <td class="right text-3 text-xs nowrap">{{ fmtTime(s.created_at) }}</td>
            </tr>
            <tr v-if="!items.length && !loading"><td colspan="8"><div class="empty">暂无记录</div></td></tr>
          </tbody>
        </table>
      </div>
      <pager :page="page" :pages="pages" @go="go"></pager>
    </div>
  </div>`,
};

/* ---------------------------- 提交详情 ---------------------------- */
const SubmissionView = {
  components: { StatusBadge, MdView },
  props: { id: [String, Number] },
  data() { return { loading: true, s: null, timer: null }; },
  async created() {
    await this.load();
    if (this.s && (this.s.status === 'Pending' || this.s.status === 'Judging')) {
      this.timer = setInterval(async () => {
        await this.load();
        if (this.s.status !== 'Pending' && this.s.status !== 'Judging') {
          clearInterval(this.timer); this.timer = null;
        }
      }, 800);
    }
  },
  beforeUnmount() { if (this.timer) clearInterval(this.timer); },
  methods: {
    fmtTime, timeAgo, statusOf,
    async load() {
      try {
        this.s = await Api.get('/submissions/' + this.id);
        this.loading = false;
      } catch (e) { toast(e.message, 'err'); this.loading = false; }
    },
    async rejudge() {
      try { await Api.post('/submissions/' + this.id + '/rejudge'); toast('已重新入队', 'ok'); location.reload(); }
      catch (e) { toast(e.message, 'err'); }
    },
    verdictColor(st) { return statusOf(st).color; },
    highlight(code, lang) {
      try {
        if (window.hljs && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value;
      } catch (e) { /* ignore */ }
      return escapeHtml(code || '');
    },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="s">
    <div class="flex items-center gap-2 mb-3 text-sm text-3">
      <a href="#/submissions">提交记录</a><span>/</span><span>#{{ s.id }}</span>
    </div>

    <div class="verdict-hero mb-4" :style="{ borderColor: verdictColor(s.status) + '44' }">
      <div class="verdict-icon" :style="{ background: 'color-mix(in srgb,' + verdictColor(s.status) + ' 14%, transparent)', color: verdictColor(s.status) }">
        {{ s.status === 'Accepted' ? '✓' : (s.status === 'Pending' || s.status === 'Judging' ? '◌' : '✕') }}
      </div>
      <div style="flex:1;min-width:0">
        <div class="verdict-title" :style="{ color: verdictColor(s.status) }">{{ statusOf(s.status).label }}</div>
        <div class="verdict-sub">
          <a :href="'#/problem/' + s.problem_id" style="font-weight:600">{{ s.code }} {{ s.title }}</a>
          · {{ s.nickname || s.username }} · {{ s.language }}
          · {{ timeAgo(s.created_at) }}
        </div>
      </div>
      <div class="right" style="display:flex;gap:22px">
        <div>
          <div class="text-xs text-3">用时</div>
          <div class="mono" style="font-size:17px;font-weight:650">{{ s.time_used }} <small style="color:var(--text-3);font-size:11px">ms</small></div>
        </div>
        <div>
          <div class="text-xs text-3">内存</div>
          <div class="mono" style="font-size:17px;font-weight:650">{{ s.memory_used }} <small style="color:var(--text-3);font-size:11px">MB</small></div>
        </div>
        <div>
          <div class="text-xs text-3">测试点</div>
          <div class="mono" style="font-size:17px;font-weight:650">{{ s.passed_cases }}/{{ s.total_cases }}</div>
        </div>
      </div>
    </div>

    <div class="grid gap-4" style="grid-template-columns: minmax(0,1fr) 320px;align-items:start">
      <div class="card">
        <div class="card-head">
          <div class="card-title">源代码</div>
          <span class="text-xs text-3 mono">{{ s.language }}</span>
        </div>
        <div v-if="s.code" style="padding:14px 16px">
          <pre class="code-block" style="margin:0;max-height:520px;overflow:auto"><code class="hljs" v-html="highlight(s.code, s.language)"></code></pre>
        </div>
        <div v-else class="empty">
          代码不可见（仅本人、管理员或已通过该题者可查看）
        </div>
      </div>

      <div class="grid gap-4">
        <div class="card card-pad">
          <div class="card-title mb-3">评测详情</div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">提交编号</span><span class="mono text-sm">#{{ s.id }}</span>
          </div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">得分</span><span class="text-sm mono">{{ s.score }}</span>
          </div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">提交时间</span><span class="text-sm">{{ fmtTime(s.created_at) }}</span>
          </div>
          <div class="flex" style="justify-content:space-between;padding:5px 0">
            <span class="text-sm text-2">评测完成</span><span class="text-sm">{{ fmtTime(s.judged_at) }}</span>
          </div>
          <button v-if="store.user && can('judge.rejudge')" class="btn btn-sm btn-block mt-3" @click="rejudge">重新评测</button>
        </div>

        <div class="card card-pad">
          <div class="card-title mb-3">测试点</div>
          <div class="case-grid">
            <div v-for="c in s.detail" :key="c.idx" class="case-item"
                 :style="{ borderColor: verdictColor(c.status) + '55' }">
              <div class="ci-top">
                <span class="ci-idx">#{{ c.idx }}</span>
                <span class="badge" :class="statusOf(c.status).cls" style="height:18px;font-size:10px;padding:0 5px">
                  {{ statusOf(c.status).short }}
                </span>
              </div>
              <div class="ci-meta">{{ c.time }} ms · {{ c.memory }} MB</div>
            </div>
            <div v-if="!s.detail || !s.detail.length" class="text-3 text-sm">暂无测试点数据</div>
          </div>
          <div v-if="s.message" class="mt-3">
            <div class="text-xs text-3 mb-2" style="font-weight:650">附加信息</div>
            <pre class="code-block" style="font-size:11.5px;max-height:260px;overflow:auto">{{ s.message }}</pre>
          </div>
        </div>
      </div>
    </div>
  </div>`,
};

/* ===== js/views2.js ===== */
/* ============================================================
   页面视图 Part 2：排行 / 比赛 / 讨论 / 用户 / 设置 / 管理
   ============================================================ */

/* ---------------------------- 排行榜 / 成员 ---------------------------- */
const RankingView = {
  components: { Pager, Avatar },
  data() {
    return {
      loading: true, items: [], total: 0, pages: 1, page: 1,
      tagList: [], tagFilter: '', palette: [],
    };
  },
  computed: {
    podium() { return this.page === 1 && !this.tagFilter ? this.items.slice(0, 3) : []; },
  },
  async created() { await this.load(); this.loadTags(); },
  methods: {
    fmtTime,
    async load() {
      this.loading = true;
      try {
        const q = '/ranking?page=' + this.page + '&size=20'
          + (this.tagFilter ? '&tag=' + encodeURIComponent(this.tagFilter) : '');
        const d = await Api.get(q);
        this.items = d.items; this.total = d.total; this.pages = d.pages;
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async loadTags() {
      try {
        const d = await Api.get('/user-tags');
        this.tagList = (d.items || []).filter(t => t.count > 0 || t.t);
        this.palette = d.palette || [];
      } catch (e) { /* 标签拉不到不影响榜单 */ }
    },
    pickTag(t) {
      this.tagFilter = t; this.page = 1; this.load();
    },
    go(p) { this.page = p; this.load(); },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">排行榜</h1>
        <div class="page-sub">按通过题目数排序，通过数相同时提交更少者优先</div>
      </div>
      <div class="color-legend">
        <span class="cl-item"><i class="n-owner">金</i>站长</span>
        <span class="cl-item"><i class="n-admin">紫</i>管理员</span>
        <span class="cl-item"><i class="n-mod">青</i>版主</span>
        <span class="cl-item"><i class="n-red">红</i><i class="n-orange">橙</i><i class="n-green">绿</i><i class="n-blue">蓝</i>按 Rating</span>
        <span class="cl-item"><i class="n-brown">棕</i>作弊者</span>
      </div>
    </div>

    <div class="member-filter" v-if="tagList.length">
      <button class="mf-chip" :class="{ on: !tagFilter }" @click="pickTag('')">全部成员</button>
      <button v-for="t in tagList" :key="t.t" class="mf-chip"
              :class="{ on: tagFilter === t.t }" @click="pickTag(t.t)">
        <span class="mf-dot" :class="t.c ? 'ut-bg-' + t.c : ''"></span>{{ t.t }}
        <b v-if="t.count">{{ t.count }}</b>
      </button>
    </div>

    <div class="podium" v-if="podium.length === 3">
      <div v-for="(u, i) in podium" :key="u.id" class="podium-card" :class="{ first: i === 0 }">
        <span v-if="i === 0" class="crown">👑</span>
        <span class="rank-badge">{{ ['1ST','2ND','3RD'][i] }}</span>
        <avatar :name="u.nickname || u.username" size="lg" :src="(u || {}).avatar"></avatar>
        <a class="p-name" :href="'#/user/' + u.id"><uname :u="u"></uname></a>
        <div class="p-score"><b>{{ u.solved }}</b><span>题通过</span></div>
        <div class="p-meta">{{ u.total }} 次提交</div>
      </div>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th style="width:64px">排名</th><th>选手</th>
              <th class="right" style="width:100px">通过题数</th>
              <th class="right" style="width:100px">提交次数</th>
              <th class="right" style="width:100px">通过率</th>
              <th class="right" style="width:140px">注册时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(u, i) in items" :key="u.id">
              <td>
                <span v-if="page === 1 && i < 3 && !tagFilter" class="medal">{{ ['🥇','🥈','🥉'][i] }}</span>
                <span v-else class="mono text-3">{{ u.rank || ((page - 1) * 20 + i + 1) }}</span>
              </td>
              <td>
                <div class="flex items-center gap-2">
                  <avatar :name="u.nickname || u.username" size="sm" :src="(u || {}).avatar"></avatar>
                  <a :href="'#/user/' + u.id" style="font-weight:600"><uname :u="u"></uname></a>
                  <span v-if="u.role && u.role !== 'user'" class="role-tag" :class="'rt-' + u.role">{{ roleName(u.role) }}</span>
                  <span v-if="u.rating" class="tag" style="font-size:10.5px">Rating {{ u.rating }}</span>
                </div>
              </td>
              <td class="right mono" style="font-weight:700;font-size:14.5px">{{ u.solved }}</td>
              <td class="right mono text-2">{{ u.total }}</td>
              <td class="right mono text-2">{{ u.total ? Math.round(u.ac_count / u.total * 100) : 0 }}%</td>
              <td class="right text-3 text-xs">{{ fmtTime(u.created_at).slice(0, 10) }}</td>
            </tr>
            <tr v-if="!items.length && !loading"><td colspan="6"><div class="empty">暂无数据</div></td></tr>
          </tbody>
        </table>
      </div>
      <pager :page="page" :pages="pages" @go="go"></pager>
    </div>
  </div>`,
};

/* ---------------------------- 比赛列表 ---------------------------- */
const ContestsView = {
  data() {
    return {
      loading: true, items: [], now: Math.floor(Date.now() / 1000), timer: null,
      tab: 'home',
      // 我的比赛（含个人赛 / 邀请赛 / 待审的公开赛）
      mine: [], mineLoading: false,
      // 新建比赛：直接建，不需要工单；想上首页再点「申请成为公开赛」
      applyModal: false, applyBusy: false,
      applyForm: { title: '', description: '', start: '', end: '', rule: 'ACM',
                   kind: 'invitational', ids: [] },
      problems: [],
      // 申请公开赛
      reqModal: false, reqBusy: false, reqTarget: null,
      reqForm: { rated: false, reason: '' },
      // 比赛管理员的审核队列
      queue: [], queueLoading: false, reviewNote: '', reviewBusy: 0,
    };
  },
  computed: {
    running() { return this.items.find(c => c.status === 'running') || null; },
    remain() {
      const c = this.running;
      return c ? Math.max(0, c.end_at - this.now) : 0;
    },
    dd() { return String(Math.floor(this.remain / 86400)).padStart(2, '0'); },
    hh() { return String(Math.floor(this.remain % 86400 / 3600)).padStart(2, '0'); },
    mm() { return String(Math.floor(this.remain % 3600 / 60)).padStart(2, '0'); },
    solvedTotal() { return this.items.reduce((s, c) => s + (c.problem_count || 0), 0); },
    runningCount() { return this.items.filter(c => c.status === 'running').length; },
    endedCount() { return this.items.filter(c => c.status === 'ended').length; },
    canReview() { return canPerm('contest.review'); },
    pendingCount() { return this.queue.filter(q => q.status === 'pending').length; },
  },
  async created() {
    await this.loadHome();
    this.timer = setInterval(() => { this.now = Math.floor(Date.now() / 1000); }, 15000);
    if (store.user) this.loadMine();
    if (this.canReview) this.loadQueue();
  },
  unmounted() { if (this.timer) clearInterval(this.timer); },
  methods: {
    fmtTime, timeAgo,
    label(s) { return { running: '进行中', upcoming: '未开始', ended: '已结束' }[s] || s; },
    cls(s) { return { running: 'cs-running', upcoming: 'cs-upcoming', ended: 'cs-ended' }[s] || 'cs-ended'; },

    async loadHome() {
      this.loading = true;
      try {
        const d = await Api.get('/contests');
        this.items = d.items || [];
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async loadMine() {
      if (!store.user) return;
      this.mineLoading = true;
      try {
        const d = await Api.get('/contests?mine=1');
        this.mine = d.items || [];
      } catch (e) { /* 未登录等情况静默 */ }
      this.mineLoading = false;
    },
    async loadQueue() {
      this.queueLoading = true;
      try {
        const d = await Api.get('/contest-requests?status=all');
        this.queue = d.items || [];
      } catch (e) { /* 没有审核权时静默 */ }
      this.queueLoading = false;
    },

    /* 新建比赛：默认 invitdational（邀请赛，不进首页），想公开走申请 */
    openApply() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      const now = new Date();
      const pad = n => String(n).padStart(2, '0');
      const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
        + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      this.applyForm = {
        title: '', description: '', rule: 'ACM',
        // 有审核权的人默认办公开赛（他们建赛就是要正式比赛），普通成员默认邀请赛
        kind: this.canReview ? 'public' : 'invitational',
        ids: [],
        start: fmt(now), end: fmt(new Date(now.getTime() + 2 * 3600 * 1000)),
      };
      // 自己的题和公开题都能选：私有比赛也可以用自己的私有题
      Api.get('/problems?size=100').then(d => { this.problems = d.items || []; }).catch(() => {});
      if (store.user) {
        Api.get('/problems?mine=1&size=100').then(d => {
          const seen = new Set(this.problems.map(p => p.id));
          (d.items || []).forEach(p => { if (!seen.has(p.id)) this.problems.push(p); });
        }).catch(() => {});
      }
      this.applyModal = true;
    },
    async submitApply() {
      const f = this.applyForm;
      if (!f.title.trim()) return toast('请填写比赛标题', 'err');
      if (!f.start || !f.end) return toast('请选择起止时间', 'err');
      const s = Math.floor(new Date(f.start).getTime() / 1000);
      const e = Math.floor(new Date(f.end).getTime() / 1000);
      if (!(e > s)) return toast('结束时间要晚于开始时间', 'err');
      this.applyBusy = true;
      try {
        const d = await Api.post('/contests', {
          title: f.title.trim(), description: f.description, rule: f.rule,
          kind: f.kind, start_at: s, end_at: e, problem_ids: f.ids || [],
        });
        this.applyModal = false;
        this.reqTarget = Object.assign({ id: d.id, title: f.title.trim() }, d);
        await this.loadMine();
        if (f.kind === 'invitational') {
          toast('邀请赛已创建，邀请码：' + (d.invite_code || '') + '（也可稍后在「我的比赛」里查看）', 'ok');
        } else if (f.kind === 'public') {
          toast('公开赛已创建，已出现在比赛首页', 'ok');
        } else {
          toast('个人赛已创建，在「我的比赛」里能看到', 'ok');
        }
        this.tab = 'mine';
        // 想进比赛首页？同一次操作里顺手引导去申请，少跳一步
        if (!this.canReview) {
          if (confirm('比赛已建好，只有你自己（和拿到邀请码的人）能看到。\n'
                      + '要让它在比赛首页出现，需要申请成为公开赛。现在申请吗？')) {
            this.openRequest(this.reqTarget);
          }
        }
      } catch (err) { toast(err.message, 'err'); }
      this.applyBusy = false;
    },

    /* 申请成为公开赛 */
    openRequest(c) {
      this.reqTarget = c;
      this.reqForm = { rated: false, reason: '' };
      this.reqModal = true;
    },
    async submitRequest() {
      const f = this.reqForm;
      if ((f.reason || '').trim().length < 10) return toast('申请理由至少写 10 个字', 'err');
      this.reqBusy = true;
      try {
        await Api.post('/contests/' + this.reqTarget.id + '/request',
                       { rated: f.rated, reason: f.reason.trim() });
        this.reqModal = false;
        toast('申请已提交，比赛管理员审核通过后会出现在比赛首页', 'ok');
        await this.loadMine();
      } catch (e) { toast(e.message, 'err'); }
      this.reqBusy = false;
    },

    /* 审核队列 */
    async approve(q, rated) {
      this.reviewBusy = q.id;
      try {
        await Api.put('/contest-requests/' + q.id, {
          action: 'approve', rated: rated ? 1 : (q.rated ? 1 : 0),
          note: this.reviewNote || '',
        });
        toast('已通过：比赛已作为 ' + (rated ? 'rated' : 'unrated') + ' 公开赛上首页', 'ok');
        this.reviewNote = '';
        await Promise.all([this.loadQueue(), this.loadHome()]);
      } catch (e) { toast(e.message, 'err'); }
      this.reviewBusy = 0;
    },
    async reject(q) {
      const note = (this.reviewNote || '').trim();
      if (!note) return toast('驳回请写理由，办赛人要知道怎么改', 'err');
      this.reviewBusy = q.id;
      try {
        await Api.put('/contest-requests/' + q.id, { action: 'reject', note });
        toast('已驳回', 'ok');
        this.reviewNote = '';
        await this.loadQueue();
      } catch (e) { toast(e.message, 'err'); }
      this.reviewBusy = 0;
    },
    copyInvite(c) {
      const url = location.origin + location.pathname + '#/contest/' + c.id
        + (c.invite_code ? '?code=' + c.invite_code : '');
      navigator.clipboard.writeText(url).then(
        () => toast('邀请链接已复制（含邀请码）', 'ok'),
        () => toast(url, 'ok'));
    },
    kindName(k) { return this.contestKindName(k); },
    stateOf(c) {
      if (c.on_home) return { k: 'ok', t: c.rated ? 'Rated 公开赛' : 'Unrated 公开赛' };
      if (c.review === 'pending') return { k: 'wait', t: '待审核' };
      if (c.review === 'rejected') return { k: 'bad', t: '已驳回' };
      return { k: 'priv', t: '未公开' };
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">比赛</h1>
        <div class="page-sub">检验训练成果，和别人同场竞技</div>
      </div>
      <button v-if="store.user" class="btn" @click="openApply">举办比赛</button>
    </div>

    <div class="tabs mb-3">
      <button class="tab" :class="{ on: tab === 'home' }" @click="tab = 'home'">比赛首页</button>
      <button v-if="store.user" class="tab" :class="{ on: tab === 'mine' }"
              @click="tab = 'mine'; loadMine()">
        我的比赛 <span class="tab-badge">{{ mine.length }}</span>
      </button>
      <button v-if="canReview" class="tab" :class="{ on: tab === 'review' }"
              @click="tab = 'review'; loadQueue()">
        公开赛审核 <span class="tab-badge">{{ pendingCount }}</span>
      </button>
    </div>

    <!-- ============ 比赛首页：只放 public + approved ============ -->
    <template v-if="tab === 'home'">
      <div v-if="running" class="contest-banner">
        <div class="cb-main">
          <span class="cb-eyebrow"><span class="pulse"></span>正在进行</span>
          <h2>{{ running.title }}</h2>
          <p>{{ (running.description || '比赛进行中，随时可以加入。').slice(0, 80) }}</p>
        </div>
        <div class="cb-side">
          <div class="cb-clock">
            <div class="cb-unit"><b>{{ dd }}</b><span>天</span></div>
            <div class="cb-unit"><b>{{ hh }}</b><span>时</span></div>
            <div class="cb-unit"><b>{{ mm }}</b><span>分</span></div>
          </div>
          <a class="cb-btn" :href="'#/contest/' + running.id">进入比赛 →</a>
        </div>
      </div>

      <div class="split">
        <div>
          <div class="grid grid-2">
            <div v-for="c in items" :key="c.id" class="card card-pad contest-card">
              <div class="flex items-center gap-2">
                <span class="contest-status" :class="cls(c.status)">
                  <span class="dot" :style="{ background: 'currentColor' }"></span>{{ label(c.status) }}
                </span>
                <span class="tag">{{ contestRuleName(c.rule) }}</span>
                <span class="tag">{{ c.problem_count }} 题</span>
                <span v-if="c.rated" class="tag rate-tag">Rated</span>
                <span v-else class="tag">Unrated</span>
              </div>
              <a :href="'#/contest/' + c.id" style="font-size:16.5px;font-weight:660;color:var(--text)">{{ c.title }}</a>
              <div class="text-sm text-2" style="white-space:pre-wrap">{{ (c.description || '').slice(0, 90) }}</div>
              <div class="flex items-center gap-3 text-xs text-3" style="border-top:1px solid var(--border);padding-top:10px">
                <span>{{ fmtTime(c.start_at) }}</span>
                <span>→</span>
                <span>{{ fmtTime(c.end_at) }}</span>
                <span class="ml-auto" v-if="c.joined" style="color:var(--ok)">已报名</span>
              </div>
            </div>
            <div v-if="!items.length && !loading" class="card"><div class="empty">暂无公开比赛</div></div>
          </div>
        </div>

        <aside class="aside">
          <div class="card card-pad side-card">
            <div class="side-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 15a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z"/><path d="M8.2 13.6 7 22l5-3 5 3-1.2-8.4"/></svg>
              赛制说明
            </div>
            <div class="side-hint">
              <b style="color:var(--text)">ACM 赛制</b><br>
              按通过题数与总用时排名，每次错误提交罚时 20 分钟。<br><br>
              <b style="color:var(--text)">OI 赛制</b><br>
              按测试点得分累计，同一题取最高分，不计算罚时。
            </div>
          </div>
          <div class="card card-pad side-card">
            <div class="side-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/></svg>
              赛事概况
            </div>
            <div class="side-list">
              <div class="side-row"><span class="nm">公开比赛</span><span class="val">{{ items.length }}</span></div>
              <div class="side-row"><span class="nm">累计题目</span><span class="val">{{ solvedTotal }}</span></div>
              <div class="side-row"><span class="nm">进行中</span><span class="val">{{ runningCount }}</span></div>
              <div class="side-row"><span class="nm">已结束</span><span class="val">{{ endedCount }}</span></div>
            </div>
          </div>
          <div class="card card-pad side-card">
            <div class="side-title">比赛类型</div>
            <div class="side-hint">
              <b style="color:var(--text)">个人赛</b>：自己办的练习赛，只有你能看到。<br><br>
              <b style="color:var(--text)">邀请赛</b>：凭邀请码加入，只有受邀的人能看到。<br><br>
              <b style="color:var(--text)">公开赛</b>：经管理员审核后出现在本页，分 rated / unrated。
            </div>
          </div>
        </aside>
      </div>
    </template>

    <!-- ============ 我的比赛 ============ -->
    <template v-else-if="tab === 'mine'">
      <div class="notice mb-3">
        这里是你办的全部比赛。<b>个人赛 / 邀请赛不会出现在比赛首页</b>；
        想让别人在首页看到，点「申请成为公开赛」，由比赛管理员审核。
      </div>
      <div v-if="mineLoading" class="card"><div class="empty">加载中…</div></div>
      <div v-else-if="!mine.length" class="card">
        <div class="empty">
          还没有举办过比赛，点右上角「举办比赛」开始
        </div>
      </div>
      <div v-else class="card">
        <div v-for="c in mine" :key="c.id" class="myc-row">
          <div class="myc-main">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="ct-state" :class="'mc-' + stateOf(c).k">{{ stateOf(c).t }}</span>
              <span class="tag">{{ kindName(c.kind) }}</span>
              <span class="tag">{{ contestRuleName(c.rule) }}</span>
              <span class="tag">{{ c.problem_count }} 题</span>
              <span class="contest-status" :class="cls(c.status)">
                <span class="dot" :style="{ background: 'currentColor' }"></span>{{ label(c.status) }}
              </span>
            </div>
            <a :href="'#/contest/' + c.id" class="myc-title">{{ c.title }}</a>
            <div class="text-xs text-3">
              {{ fmtTime(c.start_at) }} → {{ fmtTime(c.end_at) }}
              <template v-if="c.kind === 'invitational' && c.invite_code">
                · 邀请码 <b class="mono" style="color:var(--brand-ink)">{{ c.invite_code }}</b>
              </template>
            </div>
            <div v-if="c.review === 'rejected' && c.review_note" class="myc-note">
              驳回理由：{{ c.review_note }}
            </div>
          </div>
          <div class="myc-ops">
            <button v-if="c.kind === 'invitational'" class="btn btn-sm" @click="copyInvite(c)">复制邀请链接</button>
            <a class="btn btn-sm" :href="'#/contest/' + c.id">进入</a>
            <button v-if="!c.on_home && c.review !== 'pending'"
                    class="btn btn-sm btn-primary" @click="openRequest(c)">
              {{ c.review === 'rejected' ? '重新申请' : '申请成为公开赛' }}
            </button>
            <span v-else-if="c.review === 'pending'" class="text-xs text-3" style="padding:0 6px">审核中…</span>
          </div>
        </div>
      </div>
    </template>

    <!-- ============ 公开赛审核（比赛管理员） ============ -->
    <template v-else>
      <div v-if="queueLoading" class="card"><div class="empty">加载中…</div></div>
      <div v-else-if="!queue.length" class="card"><div class="empty">没有公开赛申请</div></div>
      <div v-else class="card">
        <div v-for="q in queue" :key="q.id" class="myc-row">
          <div class="myc-main">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="ct-state" :class="{ 'st-pending': q.status === 'pending',
                                             'st-approved': q.status === 'approved',
                                             'st-rejected': q.status === 'rejected' }">
                {{ q.status === 'pending' ? '待审核' : q.status === 'approved' ? '已通过' : '已驳回' }}
              </span>
              <span class="tag">申请 {{ q.rated_name }}</span>
              <span class="tag">{{ kindName(q.kind) }}</span>
            </div>
            <a :href="'#/contest/' + q.contest_id" class="myc-title">{{ q.title || '（比赛已删除）' }}</a>
            <div class="text-xs text-3">
              申请人 <b>{{ q.user_name || q.user_username }}</b> · {{ timeAgo(q.created_at) }}
            </div>
            <div class="myc-note" v-if="q.reason">理由：{{ q.reason }}</div>
            <div class="myc-note" v-if="q.note">处理备注：{{ q.note }}</div>
          </div>
          <div class="myc-ops" v-if="q.status === 'pending'">
            <input class="input" style="width:180px" v-model="reviewNote" placeholder="备注 / 驳回理由">
            <button class="btn btn-sm btn-primary" :disabled="reviewBusy === q.id"
                    @click="approve(q, q.rated === 1)">
              通过（{{ q.rated ? 'rated' : 'unrated' }}）
            </button>
            <button class="btn btn-sm" :disabled="reviewBusy === q.id"
                    @click="approve(q, q.rated === 0)">通过（另一种）</button>
            <button class="btn btn-sm" style="color:var(--err)" :disabled="reviewBusy === q.id"
                    @click="reject(q)">驳回</button>
          </div>
        </div>
      </div>
    </template>

    <!-- 举办比赛 -->
    <modal v-if="applyModal" title="举办比赛" @close="applyModal = false">
      <div class="notice mb-3">
        个人赛 / 邀请赛<b>不会出现在比赛首页</b>，只有你和受邀的人能看到。
        想让它在首页出现，建好后点「申请成为公开赛」。
      </div>
      <div class="field"><label class="label">比赛标题</label>
        <input class="input" v-model="applyForm.title" placeholder="例如：新生欢迎赛"></div>
      <div class="field"><label class="label">比赛类型</label>
        <div class="kind-pick">
          <label class="kind-opt" :class="{ on: applyForm.kind === 'invitational' }">
            <input type="radio" value="invitational" v-model="applyForm.kind">
            <b>邀请赛</b><span>凭邀请码加入，不进首页</span>
          </label>
          <label class="kind-opt" :class="{ on: applyForm.kind === 'private' }">
            <input type="radio" value="private" v-model="applyForm.kind">
            <b>个人赛</b><span>只有你自己能看，适合自己练</span>
          </label>
          <label class="kind-opt" v-if="canReview" :class="{ on: applyForm.kind === 'public' }">
            <input type="radio" value="public" v-model="applyForm.kind">
            <b>公开赛</b><span>直接上首页（你有审核权）</span>
          </label>
          <label class="kind-opt" :class="{ on: applyForm.kind === 'weekly' }">
            <input type="radio" value="weekly" v-model="applyForm.kind">
            <b>周赛</b><span>每周固定开赛，公开可参加</span>
          </label>
          <label class="kind-opt" :class="{ on: applyForm.kind === 'team' }">
            <input type="radio" value="team" v-model="applyForm.kind">
            <b>团队赛</b><span>组队参赛，公开榜单</span>
          </label>
        </div>
      </div>
      <div class="grid grid-2 gap-3">
        <div class="field"><label class="label">开始时间</label>
          <input class="input" type="datetime-local" v-model="applyForm.start"></div>
        <div class="field"><label class="label">结束时间</label>
          <input class="input" type="datetime-local" v-model="applyForm.end"></div>
      </div>
      <div class="grid grid-2 gap-3">
        <div class="field"><label class="label">赛制</label>
          <select class="select" v-model="applyForm.rule">
            <option value="ACM">ACM（罚时排名）</option>
            <option value="ICPC">ICPC（题数 + 罚时）</option>
            <option value="OI">OI（按得分）</option>
            <option value="SCORE">分数赛（只看分数）</option>
            <option value="CF">CF（分数 + 用时）</option>
          </select>
        </div>
        <div class="field"><label class="label">题目（选填，可多选）</label>
          <select class="select" v-model="applyForm.ids" multiple style="height:96px">
            <option v-for="p in problems" :key="p.id" :value="p.id">{{ p.code }} {{ p.title }}</option>
          </select>
        </div>
      </div>
      <div class="field"><label class="label">比赛说明</label>
        <textarea class="textarea" rows="4" v-model="applyForm.description"
                  placeholder="面向谁、考察什么、预计多少题"></textarea></div>
      <template #foot>
        <button class="btn" @click="applyModal = false">取消</button>
        <button class="btn btn-primary" :disabled="applyBusy" @click="submitApply">
          {{ applyBusy ? '创建中…' : '创建比赛' }}
        </button>
      </template>
    </modal>

    <!-- 申请成为公开赛 -->
    <modal v-if="reqModal" title="申请成为公开赛" @close="reqModal = false">
      <div class="notice mb-3">
        通过后，你的比赛会出现在<b>比赛首页</b>，所有人都能看到并报名。
        请确认题目已经准备好、时间没有冲突。
      </div>
      <div class="field">
        <label class="label">比赛：<b>{{ reqTarget && reqTarget.title }}</b></label>
      </div>
      <div class="field">
        <label class="label">计分方式</label>
        <div class="kind-pick">
          <label class="kind-opt" :class="{ on: !reqForm.rated }">
            <input type="radio" :value="false" v-model="reqForm.rated">
            <b>Unrated</b><span>不计入 rating，只排名次</span>
          </label>
          <label class="kind-opt" :class="{ on: reqForm.rated }">
            <input type="radio" :value="true" v-model="reqForm.rated">
            <b>Rated</b><span>计入 rating，会写在个人资料里</span>
          </label>
        </div>
      </div>
      <div class="field"><label class="label">申请理由（至少 10 字）</label>
        <textarea class="textarea" rows="4" v-model="reqForm.reason"
                  placeholder="比赛面向谁、题目来源、为什么希望公开"></textarea>
      </div>
      <template #foot>
        <button class="btn" @click="reqModal = false">取消</button>
        <button class="btn btn-primary" :disabled="reqBusy" @click="submitRequest">
          {{ reqBusy ? '提交中…' : '提交申请' }}
        </button>
      </template>
    </modal>
  </div>`,
};

/* ---------------------------- 比赛详情 ---------------------------- */
const ContestView = {
  components: { StatusBadge, DiffTag },
  props: { id: [String, Number] },
  data() { return { loading: true, c: null, standings: null, now: Math.floor(Date.now() / 1000), timer: null,
                   ac: null, acBusy: false,
                   // 邀请赛：URL 里带了 ?code= 就直接拿来报名，省得让用户手输
                   inviteInput: '', joinBusy: false }; },
  async created() {
    const m = /[?&]code=([A-Za-z0-9]+)/.exec(location.hash);
    if (m) this.inviteInput = m[1].toUpperCase();
    await this.load();
    this.timer = setInterval(() => { this.now = Math.floor(Date.now() / 1000); }, 1000);
  },
  beforeUnmount() { if (this.timer) clearInterval(this.timer); },
  computed: {
    remain() {
      if (!this.c) return '';
      const target = this.c.status === 'running' ? this.c.end_at : this.c.start_at;
      let s = Math.max(0, target - this.now);
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60);
      const sec = s % 60;
      const p = n => String(n).padStart(2, '0');
      return (d ? d + ' 天 ' : '') + p(h) + ':' + p(m) + ':' + p(sec);
    },
  },
  methods: {
    fmtTime, timeAgo,
    async load() {
      this.loading = true;
      try {
        this.c = await Api.get('/contests/' + this.id);
        this.standings = await Api.get('/contests/' + this.id + '/standings');
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async join() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      if (this.joinBusy) return;
      this.joinBusy = true;
      try {
        // 邀请赛必须带邀请码；个人赛 / 公开赛传空串也没关系
        await Api.post('/contests/' + this.id + '/join',
                       { invite_code: this.inviteInput || '' });
        toast('报名成功', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.joinBusy = false;
    },
    kindName(k) { return this.contestKindName(k); },
    label(s) { return { running: '进行中', upcoming: '未开始', ended: '已结束' }[s] || s; },
    canAC() { return !!store.user && canPerm('contest.edit'); },
    async runAnticheat() {
      this.acBusy = true;
      try {
        this.ac = await Api.get('/contests/' + this.id + '/anticheat');
      } catch (e) { toast(e.message, 'err'); this.ac = null; }
      this.acBusy = false;
    },
    simLevel(sim) {
      if (sim >= 0.9) return { t: '高度相似', c: 'high' };
      if (sim >= 0.75) return { t: '较相似', c: 'mid' };
      return { t: '疑似', c: 'low' };
    },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="c">
    <div class="card card-pad mb-4" style="background:linear-gradient(180deg, color-mix(in srgb, var(--brand) 5%, var(--bg-elev)), var(--bg-elev))">
      <div class="flex items-center gap-2 mb-2" style="flex-wrap:wrap">
        <span class="contest-status" :class="'cs-' + c.status">
          <span class="dot" :style="{ background: 'currentColor' }"></span>{{ label(c.status) }}
        </span>
        <span class="tag">{{ contestRuleName(c.rule) }}</span>
        <span class="tag">{{ kindName(c.kind) }}</span>
        <span v-if="c.kind === 'public'" class="tag rate-tag" v-show="c.rated">Rated</span>
        <span v-if="c.kind === 'public' && !c.rated" class="tag">Unrated</span>
        <span v-if="!c.on_home" class="tag" style="color:var(--warn)"
              title="这场比赛没有出现在比赛首页，只有办了赛、报过名或被邀请的人能看到">私有</span>
      </div>
      <h1 class="page-title" style="font-size:25px">{{ c.title }}</h1>
      <div class="text-sm text-2 mt-2" style="white-space:pre-wrap">{{ c.description }}</div>
      <div class="flex items-center gap-4 mt-3" style="flex-wrap:wrap">
        <div>
          <div class="text-xs text-3">{{ c.status === 'running' ? '距离结束' : (c.status === 'upcoming' ? '距离开始' : '已结束于') }}</div>
          <div class="countdown" style="font-size:18px">{{ c.status === 'ended' ? fmtTime(c.end_at) : remain }}</div>
        </div>
        <div style="width:1px;height:32px;background:var(--border)"></div>
        <div>
          <div class="text-xs text-3">时间</div>
          <div class="text-sm">{{ fmtTime(c.start_at) }} — {{ fmtTime(c.end_at) }}</div>
        </div>
        <!-- 邀请赛：报名要先填邀请码。带 ?code= 打开时已自动填好 -->
        <div v-if="c.need_invite && !c.joined && c.status !== 'ended'"
             class="flex items-center gap-2 ml-auto">
          <input class="input" style="width:140px;text-transform:uppercase"
                 v-model="inviteInput" placeholder="邀请码" maxlength="12">
          <button class="btn btn-primary" :disabled="joinBusy" @click="join">凭邀请码报名</button>
        </div>
        <button v-else-if="!c.joined && c.status !== 'ended'" class="btn btn-primary ml-auto"
                :disabled="joinBusy" @click="join">报名参赛</button>
        <span v-else-if="c.joined" class="badge ac ml-auto" style="height:26px">已报名</span>
      </div>
      <!-- 办赛人视角：还没上首页就顺手提一句，别让他以为别人也能看到 -->
      <div v-if="c.is_owner && !c.on_home" class="notice mt-3">
        这场比赛<b>不会出现在比赛首页</b>。
        <template v-if="c.review === 'pending'">公开赛申请正在审核中。</template>
        <template v-else-if="c.review === 'rejected'">公开赛申请被驳回：{{ c.review_note }}</template>
        <template v-else>想让它上首页，请到「我的比赛」里申请成为公开赛。</template>
      </div>
      <div v-if="c.is_owner && c.kind === 'invitational' && c.invite_code" class="notice mt-3">
        邀请码 <b class="mono">{{ c.invite_code }}</b> —— 把 <code class="mono">#/contest/{{ c.id }}?code={{ c.invite_code }}</code>
        发给受邀的人，他们打开就能直接报名。
      </div>
    </div>

    <div class="grid gap-4" style="grid-template-columns: 340px minmax(0,1fr);align-items:start">
      <div class="card">
        <div class="card-head"><div class="card-title">题目列表</div></div>
        <div>
          <a v-for="p in c.problems" :key="p.id" :href="'#/problem/' + p.id" class="list-row" style="color:inherit">
            <span class="mono" style="width:20px;font-weight:700;color:var(--brand)">{{ p.slot }}</span>
            <span style="flex:1" class="truncate">{{ p.title }}</span>
            <span v-if="p.solved" style="color:var(--ok);font-weight:700">✓</span>
            <span v-else class="text-3 text-xs">{{ p.difficulty }}</span>
          </a>
          <div v-if="!c.problems.length" class="empty">暂无题目</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">实时排名</div>
          <span class="text-xs text-3">{{ contestRuleName(c.rule) }} · 错误提交罚时 20 分钟</span>
        </div>
        <div class="table-wrap">
          <table class="tbl compact standings">
            <thead>
              <tr>
                <th style="width:52px">名次</th>
                <th>选手</th>
                <th class="right" style="width:60px">题数</th>
                <th v-if="['OI','SCORE','CF'].includes(c.rule)" class="right" style="width:70px">总分</th>
                <th v-else class="right" style="width:70px">罚时</th>
                <th v-for="p in standings.problems" :key="p.id" class="center" style="width:66px">{{ p.slot }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in standings.rows" :key="r.user_id">
                <td class="mono text-3">{{ r.rank }}</td>
                <td><a :href="'#/user/' + r.user_id" style="font-weight:600">{{ r.nickname || r.username }}</a></td>
                <td class="right mono pts">{{ r.solved }}</td>
                <td v-if="['OI','SCORE','CF'].includes(c.rule)" class="right mono">{{ r.score }}</td>
                <td v-else class="right mono text-2">{{ r.penalty }}</td>
                <td v-for="p in standings.problems" :key="p.id" class="center">
                  <template v-if="r.cells[p.id]">
                    <span v-if="r.cells[p.id].ac_at !== null && r.cells[p.id].ac_at !== undefined" class="cell-ac">
                      {{ ['OI','SCORE','CF'].includes(c.rule) ? r.cells[p.id].score : '+' + r.cells[p.id].tries }}
                      <small v-if="!['OI','SCORE','CF'].includes(c.rule)">{{ r.cells[p.id].ac_at }}′</small>
                    </span>
                    <span v-else-if="['OI','SCORE','CF'].includes(c.rule)" class="cell-try">{{ r.cells[p.id].score }}</span>
                    <span v-else class="cell-try">-{{ r.cells[p.id].tries }}</span>
                  </template>
                  <span v-else class="text-3">·</span>
                </td>
              </tr>
              <tr v-if="!standings.rows.length"><td :colspan="5 + standings.problems.length"><div class="empty">还没有人提交</div></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 反作弊（仅 contest.edit） -->
    <div v-if="canAC()" class="card mt-4">
      <div class="card-head">
        <div class="card-title">反作弊检查</div>
        <button class="btn btn-sm btn-primary" :disabled="acBusy" @click="runAnticheat">
          {{ acBusy ? '比对中…' : '运行检查' }}
        </button>
      </div>
      <div class="card-pad" style="padding-top:0">
        <div class="hint-text">
          两两比对选手代码（去注释、去空白后的相似度）。结果只是线索，需要人工确认后再处理；
          不会自动处罚任何人。
        </div>
        <div v-if="ac">
          <div class="text-sm text-2 mb-2">
            已比对 {{ ac.compared || 0 }} 份提交（{{ ac.users || 0 }} 名选手 / {{ ac.submissions || 0 }} 次提交），
            发现 <b>{{ ac.pairs.length }}</b> 组疑似相似。
          </div>
          <div v-if="ac.pairs.length" class="table-wrap">
            <table class="tbl compact">
              <thead><tr>
                <th style="width:86px">相似度</th><th style="width:76px">判定</th><th>题目</th>
                <th>选手 A</th><th>选手 B</th><th class="right" style="width:150px">对比</th>
              </tr></thead>
              <tbody>
                <tr v-for="(pr, i) in ac.pairs" :key="i">
                  <td><div class="ac-sim"><div class="ac-sim-bar">
                    <div class="ac-sim-fill" :class="'lv-' + simLevel(pr.sim).c"
                         :style="{ width: Math.round(pr.sim * 100) + '%' }"></div>
                  </div><span class="mono text-xs">{{ Math.round(pr.sim * 100) }}%</span></div></td>
                  <td><span class="ac-flag" :class="'af-' + simLevel(pr.sim).c">{{ simLevel(pr.sim).t }}</span></td>
                  <td><b class="mono">{{ pr.slot }}</b> <span class="text-sm">{{ pr.title }}</span></td>
                  <td><a :href="'#/user/' + pr.a.user_id">{{ pr.a.nickname }}</a>
                    <span v-if="!pr.same_lang" class="text-xs text-3">（{{ pr.a.language }}）</span></td>
                  <td><a :href="'#/user/' + pr.b.user_id">{{ pr.b.nickname }}</a>
                    <span v-if="!pr.same_lang" class="text-xs text-3">（{{ pr.b.language }}）</span></td>
                  <td class="right">
                    <a class="btn btn-sm" :href="'#/submission/' + pr.a.submission_id">A 的提交</a>
                    <a class="btn btn-sm" :href="'#/submission/' + pr.b.submission_id" style="margin-left:4px">B 的提交</a>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="empty">没有发现相似度达到阈值的提交组合</div>
        </div>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 讨论区 ---------------------------- */
const DiscussView = {
  components: { Pager },
  data() {
    return {
      loading: true, items: [], total: 0, pages: 1, page: 1, cat: 'all',
      categories: [], allCount: 0, q: '', tag: '', tags: [],
      modal: false, form: { title: '', content: '', problem_id: '', category: 'general', tags: [] },
      problems: [],
    };
  },
  async created() {
    await this.load();
    const [p, t] = await Promise.all([
      Api.get('/problems?size=100').catch(() => ({ items: [] })),
      Api.get('/posts/tags').catch(() => ({ items: [] })),
    ]);
    this.problems = p.items || [];
    this.tags = t.items || [];
  },
  computed: {
    hot() {
      return [...this.problems]
        .sort((a, b) => (b.total_submissions || 0) - (a.total_submissions || 0))
        .slice(0, 5);
    },
    answered() { return this.items.filter(p => p.replies > 0).length; },
    currentCatName() {
      const c = this.categories.find(x => x.key === this.cat);
      return c ? c.name : '全部话题';
    },
    currentCatDesc() {
      const c = this.categories.find(x => x.key === this.cat);
      return c ? c.desc : '所有分类的话题都显示在这里';
    },
  },
  methods: {
    timeAgo,
    async load() {
      this.loading = true;
      try {
        const q = new URLSearchParams({ page: this.page, size: 20 });
        if (this.cat !== 'all') q.set('category', this.cat);
        if (this.q) q.set('q', this.q);
        if (this.tag) q.set('tag', this.tag);
        const d = await Api.get('/posts?' + q.toString());
        this.items = d.items; this.total = d.total; this.pages = d.pages;
        this.categories = d.categories || [];
        this.allCount = d.all_count || 0;
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    switchCat(key) {
      if (this.cat === key) return;
      this.cat = key; this.page = 1; this.load();
    },
    search() { this.page = 1; this.load(); },
    setTag(t) { this.tag = (this.tag === t ? '' : t); this.page = 1; this.load(); },
    addTag(e) {
      const v = (e.target.value || '').trim();
      if (v && this.form.tags.length < 5 && !this.form.tags.includes(v)) this.form.tags.push(v);
      e.target.value = '';
    },
    go(p) { this.page = p; this.load(); },
    openNew() {
      if (!store.user) return toast('请先登录', 'err');
      this.form.category = this.cat === 'all' ? 'general' : this.cat;
      this.modal = true;
    },
    async submit() {
      if (!store.user) return toast('请先登录', 'err');
      try {
        const body = {
          title: this.form.title, content: this.form.content, category: this.form.category,
          tags: (this.form.tags || []).slice(0, 5),
        };
        if (this.form.problem_id) body.problem_id = Number(this.form.problem_id);
        await Api.post('/posts', body);
        this.modal = false;
        this.form = { title: '', content: '', problem_id: '', category: 'general', tags: [] };
        toast('发布成功', 'ok'); this.page = 1; this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
    async togglePin(p) {
      try {
        const d = await Api.post('/posts/' + p.id + '/pin', { pinned: p.pinned ? 0 : 1 });
        toast(d.pinned ? '已置顶' : '已取消置顶', 'ok');
        this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
    async movePost(p, cat) {
      if (!cat || cat === p.category) return;
      try {
        await Api.post('/posts/' + p.id + '/category', { category: cat });
        toast('已移动到「' + cat + '」', 'ok');
        this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">讨论区</h1>
        <div class="page-sub">共 {{ allCount }} 个话题 · {{ currentCatDesc }}</div>
      </div>
      <button class="btn btn-primary" @click="openNew">发起讨论</button>
    </div>

    <div class="card card-pad mb-3">
      <div class="flex gap-2">
        <input class="input" v-model="q" @keyup.enter="search" placeholder="搜索标题或正文…">
        <button class="btn btn-primary" @click="search">搜索</button>
      </div>
      <div v-if="tags.length" class="flex gap-1 mt-2" style="flex-wrap:wrap;align-items:center">
        <span class="text-xs text-3" style="font-weight:650">标签</span>
        <span class="chip" :class="{ active: !tag }" @click="setTag('')">全部</span>
        <span v-for="t in tags" :key="t.tag" class="chip" :class="{ active: tag === t.tag }"
              @click="setTag(t.tag)">{{ t.tag }} <span style="opacity:.55">{{ t.count }}</span></span>
      </div>
    </div>

    <div class="cat-bar">
      <button class="cat-pill" :class="{ on: cat === 'all' }" @click="switchCat('all')">
        全部<span class="cat-num">{{ allCount }}</span>
      </button>
      <button v-for="c in categories" :key="c.key" class="cat-pill"
              :class="{ on: cat === c.key }" @click="switchCat(c.key)">
        {{ c.name }}<span class="cat-num">{{ c.count }}</span>
      </button>
    </div>

    <div class="split">
      <div>
        <div class="card">
          <div v-for="p in items" :key="p.id" class="post-item">
            <div class="post-main">
              <div class="flex items-center gap-2">
                <span v-if="p.pinned" class="pin-tag">置顶</span>
                <span class="cat-tag" :class="'cat-' + p.category">{{ p.category_name }}</span>
                <a :href="'#/post/' + p.id" class="post-title">{{ p.title }}</a>
              </div>
              <div class="post-meta">
                <span>{{ p.nickname || p.username }}</span>
                <span v-if="p.role && p.role !== 'user'" class="role-tag" :class="'rt-' + p.role">{{ roleName(p.role) }}</span>
                <span>{{ timeAgo(p.created_at) }}</span>
                <a v-if="p.code" :href="'#/problem/' + p.problem_id" class="tag">{{ p.code }} {{ p.ptitle }}</a>
                <span v-for="t in (p.post_tags || [])" :key="t" class="tag">{{ t }}</span>
              </div>
            </div>
            <div class="post-ops" v-if="can('post.pin') || can('post.move')">
              <button v-if="can('post.pin')" class="btn btn-sm" @click.stop="togglePin(p)">
                {{ p.pinned ? '取消置顶' : '置顶' }}
              </button>
              <select v-if="can('post.move')" class="select" style="width:96px;font-size:12px"
                      :value="p.category" @change.stop="movePost(p, $event.target.value)">
                <option v-for="c in categories" :key="c.key" :value="c.key">{{ c.name }}</option>
              </select>
            </div>
            <div class="post-count"><b>{{ p.replies }}</b>回复</div>
          </div>
          <div v-if="!items.length && !loading" class="empty">
            <div class="empty-icon">💬</div>{{ currentCatName }}还没有话题
          </div>
        </div>
        <pager :page="page" :pages="pages" @go="go"></pager>
      </div>

      <aside class="aside">
        <div class="card card-pad side-card">
          <div class="side-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="12" cy="12" r="3.4"/></svg>
            热门题目
          </div>
          <div class="side-list">
            <a v-for="(p, i) in hot" :key="p.id" :href="'#/problem/' + p.id" class="side-row">
              <span class="idx">{{ i + 1 }}</span>
              <span class="nm">{{ p.code }} {{ p.title }}</span>
              <span class="val">{{ p.pass_rate }}%</span>
            </a>
            <div v-if="!hot.length" class="side-hint">暂无数据</div>
          </div>
        </div>
        <div class="card card-pad side-card">
          <div class="side-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/></svg>
            分区说明
          </div>
          <div class="side-list" style="border-bottom:1px solid var(--border);padding-bottom:9px">
            <div v-for="c in categories" :key="c.key" class="side-row" style="align-items:flex-start">
              <span class="nm" style="white-space:normal">{{ c.name }}</span>
              <span class="val">{{ c.count }}</span>
            </div>
          </div>
          <div class="side-hint" style="padding-top:9px">
            提问请说明思路与已尝试的做法，附上代码片段更容易被解答。<br><br>
            请勿发布题目的完整答案，尊重他人的思考过程。
          </div>
          <div class="side-list" style="border-top:1px solid var(--border);padding-top:9px">
            <div class="side-row"><span class="nm">本页话题</span><span class="val">{{ items.length }}</span></div>
            <div class="side-row"><span class="nm">已有回复</span><span class="val">{{ answered }}</span></div>
          </div>
        </div>
      </aside>
    </div>

    <modal v-if="modal" title="发起讨论" @close="modal = false">
      <div class="field">
        <label class="label">发布到</label>
        <div class="cat-pick">
          <button v-for="c in categories" :key="c.key" type="button"
                  class="cat-pick-item" :class="{ on: form.category === c.key }"
                  @click="form.category = c.key">
            <b>{{ c.name }}</b><span>{{ c.desc }}</span>
          </button>
        </div>
      </div>
      <div class="field">
        <label class="label">关联题目（可选）</label>
        <select class="select" v-model="form.problem_id">
          <option value="">不关联</option>
          <option v-for="p in problems" :key="p.id" :value="String(p.id)">{{ p.code }} {{ p.title }}</option>
        </select>
      </div>
      <div class="field">
        <label class="label">标题</label>
        <input class="input" v-model="form.title" placeholder="一句话说明你的问题">
      </div>
      <div class="field">
        <label class="label">内容</label>
        <textarea class="textarea" rows="8" v-model="form.content" placeholder="支持 Markdown 与代码块"></textarea>
      </div>
      <div class="field">
        <label class="label">标签（最多 5 个，回车添加）</label>
        <input class="input" placeholder="输入标签后回车" @keyup.enter.prevent="addTag">
        <div class="flex gap-1 mt-1" style="flex-wrap:wrap">
          <span v-for="t in form.tags" :key="t" class="chip active" @click="form.tags = form.tags.filter(x => x !== t)">{{ t }} ×</span>
        </div>
      </div>
      <template #foot>
        <button class="btn" @click="modal = false">取消</button>
        <button class="btn btn-primary" @click="submit">发布</button>
      </template>
    </modal>
  </div>`,
};

/* ---------------------------- 帖子详情 ---------------------------- */
const PostView = {
  props: { id: [String, Number] },
  data() { return { loading: true, p: null, content: '', sending: false }; },
  async created() {
    try { this.p = await Api.get('/posts/' + this.id); }
    catch (e) { toast(e.message, 'err'); }
    this.loading = false;
  },
  methods: {
    timeAgo,
    async reply() {
      if (!store.user) return toast('请先登录', 'err');
      if (!this.content.trim()) return toast('回复内容不能为空', 'err');
      this.sending = true;
      try {
        await Api.post('/posts/' + this.id + '/replies', { content: this.content });
        this.content = '';
        this.p = await Api.get('/posts/' + this.id);
        toast('回复成功', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.sending = false;
    },
    async remove() {
      if (!confirm('确定删除这个帖子？')) return;
      try { await Api.del('/posts/' + this.id); toast('已删除', 'ok'); location.hash = '#/discuss'; }
      catch (e) { toast(e.message, 'err'); }
    },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="p">
    <div class="flex items-center gap-2 mb-3 text-sm text-3">
      <a href="#/discuss">讨论区</a><span>/</span><span class="cat-tag" :class="'cat-' + p.category">{{ p.category_name }}</span>
    </div>
    <div class="card mb-4">
      <div class="card-pad" style="border-bottom:1px solid var(--border)">
        <h1 style="font-size:20px;letter-spacing:-.02em">{{ p.title }}</h1>
        <div class="post-meta mt-2">
          <span class="flex items-center gap-2">
            <avatar :name="p.nickname || p.username" size="sm" :src="(p || {}).avatar"></avatar>
            <uname :u="p"></uname>
            <span v-if="p.role && p.role !== 'user'" class="role-tag" :class="'rt-' + p.role">{{ roleName(p.role) }}</span>
          </span>
          <span>{{ timeAgo(p.created_at) }}</span>
          <a v-if="p.code" :href="'#/problem/' + p.problem_id" class="tag">{{ p.code }} {{ p.ptitle }}</a>
        </div>
      </div>
      <div class="card-pad">
        <md-view :text="p.content"></md-view>
      </div>
    </div>

    <div class="card mb-4">
      <div class="card-head"><div class="card-title">回复 <span class="tab-badge">{{ p.replies.length }}</span></div></div>
      <div>
        <div v-for="r in p.replies" :key="r.id" class="post-item">
          <avatar :name="r.nickname || r.username" :src="(r || {}).avatar"></avatar>
          <div class="post-main">
            <div class="flex items-center gap-2">
              <b style="font-size:13px"><uname :u="r"></uname></b>
              <span v-if="r.role && r.role !== 'user'" class="role-tag" :class="'rt-' + r.role">{{ roleName(r.role) }}</span>
              <span class="text-xs text-3">{{ timeAgo(r.created_at) }}</span>
            </div>
            <md-view :text="r.content" class="mt-2"></md-view>
          </div>
        </div>
        <div v-if="!p.replies.length" class="empty">还没有回复</div>
      </div>
    </div>

    <div class="card card-pad">
      <div class="card-title mb-3">发表回复</div>
      <textarea class="textarea" rows="4" v-model="content" placeholder="分享你的想法…（支持 Markdown）"></textarea>
      <div class="flex gap-2 mt-3">
        <button class="btn btn-primary" @click="reply" :disabled="sending">{{ sending ? '发送中…' : '回复' }}</button>
        <button v-if="store.user && (can('post.delete') || store.user.id === p.user_id)"
                class="btn btn-danger ml-auto" @click="remove">删除帖子</button>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 题解详情 ---------------------------- */
const SolutionView = {
  props: { id: [String, Number] },
  data() {
    return {
      loading: true, s: null,
      editing: false, editTitle: '', editContent: '', saving: false,
      auditNote: '', auditBusy: false, showReviewer: false,
      fav: false, favCount: 0,
    };
  },
  async created() { await this.load(); },
  computed: {
    canReview() { return this.s && this.s.can_review; },
  },
  methods: {
    timeAgo, fmtTime,
    async load() {
      this.loading = true;
      try {
        this.s = await Api.get('/solutions/' + this.id);
        if (store.user) {
          try {
            const f = await Api.get('/solutions/' + this.id + '/favorite');
            this.fav = !!f.favorited; this.favCount = f.count || 0;
          } catch (e) { /* 收藏状态读不到不影响正文 */ }
        }
        document.title = this.s.title + ' · 题解 · YMOJ';
      } catch (e) { toast(e.message, 'err'); this.s = null; }
      this.loading = false;
    },
    async vote(val) {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        const d = await Api.post('/solutions/' + this.id + '/vote', { value: val });
        this.s.likes = d.likes; this.s.dislikes = d.dislikes; this.s.my_vote = d.my_vote;
      } catch (e) { toast(e.message, 'err'); }
    },
    async toggleFav() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        if (this.fav) {
          await Api.del('/solutions/' + this.id + '/favorite');
          this.fav = false; this.favCount = Math.max(0, this.favCount - 1);
        } else {
          await Api.post('/solutions/' + this.id + '/favorite', {});
          this.fav = true; this.favCount += 1;
        }
        toast(this.fav ? '已收藏题解' : '已取消收藏', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    startEdit() {
      this.editTitle = this.s.title;
      this.editContent = this.s.content;
      this.editing = true;
    },
    async saveEdit() {
      if (!this.editTitle.trim() || !this.editContent.trim())
        return toast('标题和内容都要填', 'err');
      this.saving = true;
      try {
        const d = await Api.put('/solutions/' + this.id,
                                { title: this.editTitle, content: this.editContent });
        this.editing = false;
        // 作者改稿会退回待审，得明确告诉他，否则页面「消失」会让人以为出错了
        toast(d.audit === 'pending' ? '已保存，需要重新审核通过后才会公开' : '已保存', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.saving = false;
    },
    async removeIt() {
      if (!confirm('确定删除这篇题解？删除后无法恢复。')) return;
      try {
        await Api.del('/solutions/' + this.id);
        toast('已删除', 'ok');
        location.hash = '#/problem/' + this.s.problem_id;
      } catch (e) { toast(e.message, 'err'); }
    },
    async audit(action) {
      if (action === 'reject' && !this.auditNote.trim())
        return toast('驳回请写明理由', 'err');
      this.auditBusy = true;
      try {
        await Api.post('/solutions/' + this.id + '/audit',
                       { action, note: this.auditNote.trim() });
        toast(action === 'approve' ? '已通过' : '已驳回', 'ok');
        this.auditNote = '';
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.auditBusy = false;
    },
    async togglePin() {
      try {
        const d = await Api.post('/solutions/' + this.id + '/pin', { pinned: !this.s.pinned });
        this.s.pinned = d.pinned;
        toast(d.pinned ? '已置顶' : '已取消置顶', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="s">
    <div class="flex items-center gap-2 mb-3 text-sm text-3">
      <a :href="'#/problem/' + s.problem_id">{{ s.problem_code || '题目' }}</a>
      <span>/</span><span>题解</span>
    </div>

    <!-- 待审 / 驳回的提示条：作者自己看到，别人根本打不开这个页面 -->
    <div v-if="s.audit === 'pending'" class="notice mb-3" style="border-color:var(--warn)">
      <b>这篇题解还在审核中。</b>只有你和题解管理员能看到，通过后才会出现在题目页的题解列表里。
    </div>
    <div v-else-if="s.audit === 'rejected'" class="notice mb-3" style="border-color:var(--err)">
      <b>这篇题解未通过审核。</b>
      <div v-if="s.audit_note" class="mt-1">理由：{{ s.audit_note }}</div>
      <div class="mt-1 text-sm text-2">按意见修改后会自动重新进入审核队列。</div>
    </div>

    <div class="card">
      <div class="card-pad" style="border-bottom:1px solid var(--border)">
        <div class="flex items-center gap-2" style="flex-wrap:wrap">
          <span v-if="s.pinned" class="sol-pin">置顶</span>
          <h1 style="font-size:21px;letter-spacing:-.02em;margin:0">{{ s.title }}</h1>
          <span v-if="s.audit !== 'approved'" class="ct-state"
                :class="s.audit === 'pending' ? 'st-pending' : 'st-rejected'">
            {{ s.audit_name }}
          </span>
        </div>
        <div class="post-meta mt-2">
          <a :href="'#/user/' + s.user_id" style="font-weight:600">{{ s.author_display }}</a>
          <span>{{ timeAgo(s.created_at) }}</span>
          <a :href="'#/problem/' + s.problem_id" class="tag">{{ s.problem_code }} {{ s.problem_title }}</a>
        </div>
      </div>

      <!-- 正文 -->
      <div v-if="!editing" class="card-pad">
        <md-view :text="s.content"></md-view>
      </div>
      <div v-else class="card-pad">
        <div class="field"><label class="label">标题</label>
          <input class="input" v-model="editTitle"></div>
        <div class="field"><label class="label">内容（Markdown）</label>
          <textarea class="textarea" rows="16" v-model="editContent"></textarea></div>
        <div class="flex gap-2">
          <button class="btn" @click="editing = false">取消</button>
          <button class="btn btn-primary" :disabled="saving" @click="saveEdit">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>

      <!-- 底栏：投票 + 作者/管理员操作 -->
      <div v-if="!editing" class="card-pad sol-foot">
        <div class="sol-votes">
          <button class="sol-vote lg" :class="{ on: s.my_vote === 1 }"
                  :disabled="!store.user || s.is_author"
                  :title="s.is_author ? '不能给自己的题解投票' : '有帮助'"
                  @click="vote(1)">▲ 有帮助 {{ s.likes }}</button>
          <button class="sol-vote lg" :class="{ on: s.my_vote === -1 }"
                  :disabled="!store.user || s.is_author"
                  :title="s.is_author ? '不能给自己的题解投票' : '没帮助'"
                  @click="vote(-1)">▼ {{ s.dislikes }}</button>
        </div>
        <div class="flex gap-2 ml-auto" style="flex-wrap:wrap">
          <button class="btn btn-sm" :class="{ 'btn-primary': fav }" @click="toggleFav">
            {{ fav ? '★ 已收藏' : '☆ 收藏' }} <span v-if="favCount" class="text-2">{{ favCount }}</span>
          </button>
          <button v-if="s.can_edit" class="btn btn-sm" @click="startEdit">编辑</button>
          <button v-if="s.can_delete" class="btn btn-sm" style="color:var(--err)"
                  @click="removeIt">删除</button>
          <button v-if="s.can_pin && s.audit === 'approved'" class="btn btn-sm" @click="togglePin">
            {{ s.pinned ? '取消置顶' : '置顶' }}
          </button>
          <button v-if="canReview && s.audit === 'pending'" class="btn btn-sm btn-primary"
                  :disabled="auditBusy" @click="audit('approve')">通过</button>
          <button v-if="canReview && s.audit === 'pending'" class="btn btn-sm"
                  :disabled="auditBusy" @click="showReviewer = !showReviewer">驳回…</button>
        </div>
      </div>

      <!-- 驳回理由输入 -->
      <div v-if="showReviewer && canReview" class="card-pad" style="border-top:1px solid var(--border)">
        <div class="field"><label class="label">驳回理由（作者能看到）</label>
          <textarea class="textarea" rows="3" v-model="auditNote"
                    placeholder="例如：只有代码没有思路说明，建议补上做法与复杂度"></textarea></div>
        <button class="btn btn-sm" style="color:var(--err)" :disabled="auditBusy"
                @click="audit('reject')">确认驳回</button>
      </div>
    </div>

    <div class="mt-3">
      <a class="btn btn-sm" :href="'#/problem/' + s.problem_id">← 回到题目</a>
    </div>
  </div>`,
};

/* ---------------------------- 个人主页 ---------------------------- */
const UserView = {
  props: { id: [String, Number] },
  data() { return { loading: true, u: null, stats: {}, heat: {}, subs: [], charts: {}, pmOn: true, ach: null }; },
  async created() {
    Api.get('/meta').then(m => { this.pmOn = !!(m.features && m.features.pm); }).catch(() => {});
    try {
      const d = await Api.get('/users/' + this.id);
      this.u = d.user; this.stats = d.stats;
      const [h, s, a] = await Promise.all([
        Api.get('/stats/heatmap?user_id=' + this.id),
        Api.get('/submissions?user_id=' + this.id + '&size=12'),
        Api.get('/achievements?user_id=' + this.id).catch(() => null),
      ]);
      this.heat = h.items; this.subs = s.items;
      this.ach = a;
    } catch (e) { toast(e.message, 'err'); }
    this.loading = false;
  },
  methods: {
    fmtTime, timeAgo,
    diffIdx(d) { return diffIndex(d); },
    // 模板里不能直接写 location.hash：Vue 3 模板表达式的作用域只有组件自身 + 少量白名单，
    // location 会被当成一个不存在的属性，赋值时抛
    // "Cannot set properties of undefined (setting 'hash')"，点击就毫无反应。
    // 成员页「发私信」按不进去就是这个原因。
    gotoPM(id) {
      if (!store.user) { window.dispatchEvent(new CustomEvent('oj-login')); return; }
      location.hash = '#/messages/' + id;
    },
  },
  computed: {
    diffList() {
      return DIFF_ORDER.map(d => ({ name: d, count: (this.stats.by_difficulty || {})[d] || 0 }));
    },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="u">
    <div class="card card-pad mb-4">
      <div class="flex items-center gap-4">
        <avatar :name="u.nickname || u.username" size="lg" :src="(u || {}).avatar"></avatar>
        <div style="flex:1;min-width:0">
          <div class="flex items-center gap-2" style="flex-wrap:wrap">
            <h1 style="font-size:21px"><uname :u="u"></uname></h1>
            <span v-if="u.role && u.role !== 'user'" class="role-tag" :class="'rt-' + u.role">{{ roleName(u.role) }}</span>
            <span class="tag">Rating {{ u.rating }}</span>
          </div>
          <div class="text-sm text-3">@{{ u.username }} · 加入于 {{ fmtTime(u.created_at).slice(0,10) }}</div>
          <div class="text-sm text-2 mt-1">{{ u.bio || '这个人很懒，什么都没写。' }}</div>
        </div>
        <div class="flex gap-4 right">
          <div class="center"><div style="font-size:22px;font-weight:700" class="mono">{{ stats.solved }}</div><div class="text-xs text-3">通过题目</div></div>
          <div class="center"><div style="font-size:22px;font-weight:700" class="mono">{{ stats.submissions }}</div><div class="text-xs text-3">总提交</div></div>
          <div class="center"><div style="font-size:22px;font-weight:700" class="mono">{{ stats.submissions ? Math.round(stats.solved / stats.submissions * 100) : 0 }}%</div><div class="text-xs text-3">通过率</div></div>
          <button v-if="pmOn && store.user && store.user.id !== u.id"
                  class="btn btn-sm" style="align-self:center"
                  @click="gotoPM(u.id)">发私信</button>
        </div>
      </div>
      <div v-if="u.banned" class="notice notice-warn mt-3">
        该账号已被封禁<template v-if="u.ban_until">，将于 {{ fmtTime(u.ban_until) }} 自动解封</template><template v-else>，为永久封禁</template>。
      </div>
      <div v-else-if="u.muted" class="notice notice-warn mt-3">
        该成员已被禁言（不能发私信、帖子与题解，仍可做题）<template v-if="u.muted_until">，将于 {{ fmtTime(u.muted_until) }} 自动解除</template><template v-else>，直至管理员解除</template><template v-if="u.muted_reason"> · 原因：{{ u.muted_reason }}</template>。
      </div>
    </div>

    <div class="grid gap-4" style="grid-template-columns: minmax(0,1fr) 320px;align-items:start">
      <div class="grid gap-4">
        <div class="card card-pad">
          <div class="card-title mb-3">提交热力图</div>
          <heatmap :items="heat"></heatmap>
        </div>
        <div class="card">
          <div class="card-head"><div class="card-title">最近提交</div></div>
          <div class="table-wrap">
            <table class="tbl compact">
              <thead><tr><th>状态</th><th>题目</th><th>语言</th><th class="right">用时</th><th class="right">时间</th></tr></thead>
              <tbody>
                <tr v-for="s in subs" :key="s.id">
                  <td><a :href="'#/submission/' + s.id"><status-badge :status="s.status"></status-badge></a></td>
                  <td><a :href="'#/problem/' + s.problem_id">{{ s.code }} {{ s.title }}</a></td>
                  <td class="text-3 mono">{{ s.language }}</td>
                  <td class="right mono num">{{ s.time_used }} ms</td>
                  <td class="right text-3 text-xs">{{ timeAgo(s.created_at) }}</td>
                </tr>
                <tr v-if="!subs.length"><td colspan="5"><div class="empty">还没有提交</div></td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div v-if="ach" class="card card-pad">
        <div class="card-head">
          <div class="card-title">成就与签到</div>
          <a href="#/achievements" class="link text-xs">全部 →</a>
        </div>
        <div class="flex items-center gap-2 text-sm text-2 mb-2">
          <span>已解锁 <b>{{ ach.unlocked_count }}</b> / {{ ach.total }} 枚勋章</span>
          <span v-if="ach.checkin">· 连续签到 <b>{{ ach.checkin.streak }}</b> 天</span>
        </div>
        <div class="flex gap-2 wrap">
          <span v-for="a in ach.items.filter(x => x.unlocked).slice(0, 8)" :key="a.key"
                class="chip" :title="a.desc">{{ a.icon }} {{ a.name }}</span>
          <span v-if="!ach.unlocked_count" class="text-xs text-3">还没有解锁成就，去做题或签到吧</span>
        </div>
      </div>
      <div class="card card-pad">
        <div class="card-title mb-3">难度分布</div>
        <div class="bars">
          <div v-for="(d, i) in diffList" :key="d.name" class="bar-row" style="grid-template-columns: 92px 1fr 30px">
            <span class="diff" :class="'diff-' + i"><i class="dot"></i>{{ d.name }}</span>
            <div class="bar-track">
              <div class="bar-fill" :style="{ width: (d.count / Math.max(1, Math.max(...diffList.map(x => x.count))) * 100) + '%' }"></div>
            </div>
            <span class="bar-val">{{ d.count }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 账号设置 ---------------------------- */
const SettingsView = {
  data() {
    return { nickname: '', bio: '', oldPwd: '', newPwd: '', saving: false,
             avatarBusy: false, avatarOn: true, dragging: false };
  },
  created() {
    if (store.user) { this.nickname = store.user.nickname || ''; this.bio = store.user.bio || ''; }
    Api.get('/meta').then(m => { this.avatarOn = !!(m.features && m.features.avatar); }).catch(() => {});
  },
  methods: {
    async save() {
      this.saving = true;
      try {
        const body = { nickname: this.nickname, bio: this.bio };
        if (this.newPwd) { body.new_password = this.newPwd; body.old_password = this.oldPwd; }
        const d = await Api.put('/auth/profile', body);
        // 改密码后后端会作废所有旧令牌（其他设备会被踢下线），
        // 并给当前设备重签一张新的。这里必须换上，否则下一个请求就 401。
        if (d.token) Api.setToken(d.token);
        store.user = d.user;
        this.oldPwd = ''; this.newPwd = '';
        toast('已保存', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.saving = false;
    },
    /* 选图后先在本地裁成 192×192 再传：省流量，也保证头像框里不会变形 */
    pickAvatar(ev) {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      cropAvatarFile(file, (dataUrl) => this.uploadAvatar(dataUrl));
    },
    /* 拖图到头像上也能换 —— 比点「选择文件」再翻目录快 */
    onAvatarDrop(ev) {
      this.dragging = false;
      if (this.store.user && this.store.user.avatar_locked) return;
      const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      cropAvatarFile(file, (dataUrl) => this.uploadAvatar(dataUrl));
    },
    openAvatarPicker() {
      if (this.avatarBusy) return;
      if (this.store.user && this.store.user.avatar_locked) {
        return toast('管理员已停用你的头像功能，如有疑问请提交工单', 'err');
      }
      if (this.$refs.avatarFile) this.$refs.avatarFile.click();
    },
    async uploadAvatar(dataUrl) {
      this.avatarBusy = true;
      try {
        const d = await Api.post('/auth/avatar', { data: dataUrl });
        store.user = d.user;
        toast('头像已更新', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.avatarBusy = false;
    },
    async removeAvatar() {
      if (!confirm('确定移除头像？移除后显示首字母色块。')) return;
      this.avatarBusy = true;
      try {
        const d = await Api.del('/auth/avatar');
        store.user = d.user;
        toast('已移除头像', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.avatarBusy = false;
    },
  },
  template: `
  <div style="max-width:620px">
    <div class="page-head"><div><h1 class="page-title">账号设置</h1>
      <div class="page-sub">修改头像、昵称、个人简介与登录密码</div></div></div>
    <div v-if="!store.user" class="card"><div class="empty">请先登录</div></div>
    <div v-else>
      <div class="card card-pad mb-4" v-if="avatarOn">
        <div class="card-title mb-3">头像</div>
        <div class="flex items-center gap-4">
          <avatar-pick :name="store.user.nickname || store.user.username" size="lg"
                       :src="store.user.avatar" :busy="avatarBusy"
                       :locked="!!store.user.avatar_locked"
                       @pick="openAvatarPicker" @drop="onAvatarDrop">
            <input ref="avatarFile" type="file" accept="image/*" style="display:none"
                   :disabled="avatarBusy" @change="pickAvatar">
          </avatar-pick>
          <div style="flex:1">
            <div class="text-sm text-2" v-if="store.user.avatar_locked">
              管理员已停用你的头像功能，如有疑问请提交工单。
            </div>
            <template v-else>
              <button class="btn btn-sm" :disabled="avatarBusy" @click="openAvatarPicker">
                {{ avatarBusy ? '处理中…' : (store.user.avatar ? '更换头像' : '上传头像') }}
              </button>
              <button v-if="store.user.avatar" class="btn btn-sm btn-danger"
                      style="margin-left:8px" :disabled="avatarBusy"
                      @click="removeAvatar">移除</button>
              <div class="hint-text mt-2">支持 JPG / PNG / GIF / WebP，也可以直接把图片拖到左边的头像上，上传时自动裁成方形。</div>
            </template>
          </div>
        </div>
      </div>

      <div class="card card-pad">
      <div class="field">
        <label class="label">用户名</label>
        <input class="input" :value="store.user.username" disabled>
        <div class="hint-text">用户名不可修改</div>
      </div>
      <div class="field">
        <label class="label">昵称</label>
        <input class="input" v-model="nickname" placeholder="显示在排行榜与提交记录中">
      </div>
      <div class="field">
        <label class="label">个人简介</label>
        <textarea class="textarea" rows="3" v-model="bio" placeholder="介绍一下自己…"></textarea>
      </div>
      <div style="border-top:1px solid var(--border);margin:18px 0;padding-top:16px">
        <div class="card-title mb-3">修改密码</div>
        <div class="field"><label class="label">原密码</label>
          <input class="input" type="password" v-model="oldPwd" placeholder="不修改密码可留空"></div>
        <div class="field"><label class="label">新密码</label>
          <input class="input" type="password" v-model="newPwd" placeholder="至少 8 位，含字母和数字"></div>
      </div>
      <button class="btn btn-primary" @click="save" :disabled="saving">{{ saving ? '保存中…' : '保存修改' }}</button>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 私信 ---------------------------- */
/* 布局：左边会话列表，右边聊天窗。手机窄屏时只显示其中一边。 */
const MessagesView = {
  // 注意 prop 名必须是 id：路由表把路径参数放进 props.id，
  // 早期写成 peerId 导致「发私信」按钮跳过来后对话窗打不开。
  props: { id: { type: [String, Number], default: '' } },
  data() {
    return { loading: true, threads: [], unreadTotal: 0, pmOn: true,
             peer: null, items: [], text: '', sending: false, err: '',
             timer: null, tick: 0,
             // 对方会话拉不到时的独立标记：和列表的 err 分开，否则左边报了错、
             // 右边那块 msg-pane 还是一块空白，看上去就是「打不开」。
             peerErr: '', seq: 0 };
  },
  computed: {
    signedIn() { return !!store.user; },
  },
  async created() {
    Api.get('/meta').then(m => { this.pmOn = !!(m.features && m.features.pm); }).catch(() => {});
    // 登录态是异步恢复的（bootstrap 里要换一次 /auth/me）。组件往往比它先建好，
    // 这时直接请求必然 401，页面就停在「还没有私信」的空白态，登录完成后也不会重来 ——
    // 用户看到的就是「私信不好使」。所以先等登录态落定，失败也不会白等超过 3 秒。
    await this.waitStore();
    await this.reload();
    // 对方回消息不会主动推过来，只能自己拉。5 秒一次，页面不可见时跳过，
    // 免得后台标签页一直白耗流量和电量。
    this.timer = setInterval(() => this.poll(), 5000);
  },
  beforeUnmount() { if (this.timer) clearInterval(this.timer); },
  watch: {
    id(v) {
      // 路由从 /messages/12 切到 /messages/13 时组件被复用，只是 prop 变了。
      // 旧代码在这里只 if (v) openThread(v)，于是：
      //   1) 目标用户已删 / id 非法 → 请求 404，只 toast 一下，右栏永远停在上一个
      //      会话或一片空白 —— 用户看到的就是「私信打不开」；
      //   2) 上一次请求慢，会把新会话的数据覆盖掉。
      if (v === '' || v === null || v === undefined) {
        this.peer = null; this.items = []; this.peerErr = '';
        return;
      }
      this.openThread(v);
    },
    // 在私信页里点登录（弹窗登录）时不会有路由变化，组件不会重建：
    // 这里补一次重新加载，否则登录成功也还是一片空白。
    signedIn(v) {
      if (v) this.reload();
      else { this.threads = []; this.peer = null; this.items = []; this.unreadTotal = 0; this.peerErr = ''; }
    },
  },
  methods: {
    timeAgo,
    login() { window.dispatchEvent(new CustomEvent('oj-login')); },
    retryPeer() { if (this.id) this.openThread(this.id); },
    // 同 UserView.gotoPM：模板表达式里拿不到全局 location，必须走方法
    openPeer(id) { location.hash = '#/messages/' + id; },
    backToList() { location.hash = '#/messages'; },
    async waitStore() {
      for (let i = 0; i < 60 && !store.ready; i++) await new Promise(r => setTimeout(r, 50));
    },
    async reload() {
      if (!store.user) { this.loading = false; return; }
      this.loading = true;
      await this.loadThreads();
      if (this.id) await this.openThread(this.id);
      this.loading = false;
    },
    async loadThreads() {
      try {
        const d = await Api.get('/messages/threads');
        this.threads = d.items || [];
        this.unreadTotal = d.unread || 0;
        this.err = '';
      } catch (e) { this.err = e.message; }
    },
    async openThread(pid) {
      // pid 来自地址栏，可能是 undefined / 非数字 / 已删除用户的 id。
      // 先挡住非法值，别把 "undefined" 拼进 URL 打一个必然 404 的请求。
      const n = Number(pid);
      if (!pid || !Number.isFinite(n) || n <= 0) {
        this.peer = null; this.items = [];
        this.peerErr = '会话地址不正确，从左侧选一个会话或去成员主页发起私信';
        return;
      }
      const my = ++this.seq;
      try {
        const d = await Api.get('/messages/with/' + n);
        if (my !== this.seq) return;      // 已经有更新的一次切换，丢弃这份旧数据
        if (d.self) {                     // 打开的是自己：#/messages/<自己的id>
          this.peer = null; this.items = [];
          this.peerErr = d.message || '不能和自己私信';
          return;
        }
        this.peer = d.peer;
        this.items = d.items || [];
        this.unreadTotal = d.unread_total || 0;
        this.peerErr = '';
        this.err = '';
        loadNotifications();
        this.$nextTick(() => this.scrollBottom());
      } catch (e) {
        if (my !== this.seq) return;
        // 失败必须把右栏清空并给出原因，否则界面会保留上一个会话的内容，
        // 让人以为「点了没反应」。
        this.peer = null; this.items = [];
        this.peerErr = e.message || '会话加载失败';
        toast(this.peerErr, 'err');
      }
    },
    async poll() {
      if (document.hidden || !store.user || !this.pmOn) return;
      this.tick++;
      if (this.peer) {
        try {
          const d = await Api.get('/messages/with/' + this.peer.id);
          const list = d.items || [];
          // 条数没变就不动 DOM：否则每次轮询都会把正在看的对话重绘一遍、
          // 把用户往上翻的历史拉回底部。
          if (list.length !== this.items.length) {
            const atBottom = this.isBottom();
            this.items = list;
            this.unreadTotal = d.unread_total || 0;
            if (atBottom) this.$nextTick(() => this.scrollBottom());
          }
        } catch (e) { /* 轮询失败不打扰用户，下一轮继续 */ }
      }
      if (this.tick % 3 === 0) await this.loadThreads();
    },
    isBottom() {
      const el = document.querySelector('.msg-thread');
      return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    },
    scrollBottom() {
      const el = document.querySelector('.msg-thread');
      if (el) el.scrollTop = el.scrollHeight;
    },
    onEnter(e) {
      // 中文输入法里按回车是「确认候选词」，这时 keydown 的 isComposing 为真。
      // 以前直接 .prevent 掉再发送，等于把用户没打完的半句话发出去。
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      this.send();
    },
    async send() {
      const content = (this.text || '').trim();
      if (!content || !this.peer || this.sending) return;
      this.sending = true;
      try {
        const d = await Api.post('/messages', { to_id: this.peer.id, content });
        this.items.push({ id: d.id, from_id: store.user.id, to_id: this.peer.id,
                          content, mine: true, created_at: d.created_at });
        // 刷新左侧列表：第一次聊天时这里原本什么都没有，用户会以为没发出去
        this.threads = [{ peer: this.peer,
                          last: { content, mine: true, created_at: d.created_at },
                          unread: 0 },
                        ...this.threads.filter(t => t.peer.id !== this.peer.id)];
        this.text = '';
        this.$nextTick(() => this.scrollBottom());
      } catch (e) { toast(e.message, 'err'); }
      this.sending = false;
    },
  },
  template: `
  <div>
    <div class="page-head"><div><h1 class="page-title">私信</h1>
      <div class="page-sub">站内一对一交流，只有你和对方能看到</div></div></div>

    <div v-if="!store.ready"><loading></loading></div>
    <div v-else-if="!store.user" class="card card-pad center" style="padding:56px 20px">
      <div class="empty-icon">✉️</div>
      <h3 style="margin:10px 0 6px">登录后使用私信</h3>
      <button class="btn btn-primary mt-3" @click="login">登录</button>
    </div>
    <div v-else-if="!pmOn" class="card"><div class="empty">站点已关闭私信功能</div></div>
    <div v-else class="msg-layout card">
      <aside class="msg-list">
        <div class="msg-list-head">最近联系 <span v-if="unreadTotal" class="tab-badge">{{ unreadTotal }}</span></div>
        <button v-for="t in threads" :key="t.peer.id" class="msg-item"
                :class="{ on: peer && peer.id === t.peer.id }"
                @click="openPeer(t.peer.id)">
          <avatar :name="t.peer.nickname || t.peer.username" size="sm" :src="(t.peer || {}).avatar"></avatar>
          <span class="msg-item-main">
            <span class="msg-item-name"><uname :u="t.peer"></uname></span>
            <span class="msg-item-last">{{ t.last.mine ? '我：' : '' }}{{ t.last.content }}</span>
          </span>
          <span v-if="t.unread" class="bell-badge">{{ t.unread > 9 ? '9+' : t.unread }}</span>
        </button>
        <div v-if="err" class="empty" style="padding:20px 10px">
          <span class="text-xs" style="color:var(--danger,#d33)">{{ err }}</span><br>
          <button class="btn btn-sm mt-2" @click="reload">重试</button>
        </div>
        <div v-else-if="!threads.length" class="empty" style="padding:22px 10px">
          还没有私信<br><span class="text-xs text-3">去别人的主页点「发私信」开始对话</span>
        </div>
      </aside>

      <section class="msg-pane">
        <div v-if="peerErr" class="empty" style="padding:60px 16px">
          <div class="empty-icon">⚠️</div>
          <div class="text-sm" style="margin-bottom:10px">{{ peerErr }}</div>
          <button class="btn btn-sm" @click="retryPeer">重试</button>
          <button class="btn btn-sm" style="margin-left:8px"
                  @click="backToList">回到列表</button>
        </div>
        <template v-else-if="peer">
          <div class="msg-pane-head">
            <a :href="'#/user/' + peer.id"><uname :u="peer"></uname></a>
            <span class="text-xs text-3">@{{ peer.username }}</span>
          </div>
          <div class="msg-thread">
            <div v-for="m in items" :key="m.id" class="msg-row" :class="{ mine: m.mine }">
              <div class="msg-bubble">{{ m.content }}</div>
              <div class="msg-time">{{ timeAgo(m.created_at) }}</div>
            </div>
            <div v-if="!items.length" class="empty" style="padding:30px 10px">还没有消息，打个招呼吧</div>
          </div>
          <div class="msg-input">
            <textarea class="textarea" rows="2" v-model="text" maxlength="2000"
                      placeholder="输入消息，回车发送（Shift+回车换行）"
                      @keydown.enter.exact="onEnter"></textarea>
            <button class="btn btn-primary" :disabled="sending || !text.trim()" @click="send">发送</button>
          </div>
        </template>
        <div v-else class="empty" style="padding:70px 16px">
          <div class="empty-icon">💬</div>选择一个会话，或去成员主页发起私信
        </div>
      </section>
    </div>
  </div>`,
};

/* ---------------------------- 工单列表 ---------------------------- */
const TicketsView = {
  components: { Pager },
  data() {
    return {
      loading: true, items: [], total: 0, pages: 1, page: 1, status: 'all', counts: {},
      kw: '', searchTimer: null,
      // 搜索条件：分类也参与过滤，比翻页找「那类问题」快得多
      category: '', catOpen: false,
      modal: false, form: { title: '', content: '', category: 'bug', private: false,
                            qq: '', problem_link: '', note: '' },
      categories: [], statuses: [], sending: false, mineOnly: false,
    };
  },
  async created() {
    const m = await Api.get('/meta').catch(() => ({ ticket_categories: [], ticket_status: [] }));
    this.categories = m.ticket_categories || [];
    this.statuses = m.ticket_status || [];
    if (store.ready && store.user) await this.load();
    else this.loading = false;
    // 从投稿中心带 ?prob=<id> 过来：直接开「题目上线」工单并预填链接
    const pm = /[?&]prob=(\d+)/.exec(location.hash || '');
    if (pm && store.ready && store.user) {
      this.openNew('probreq');
      this.form.problem_link = '#/problem/' + pm[1];
    }
  },
  watch: {
    // 登录态可能在页面挂载之后才恢复（bootstrap 是异步的）
    signedIn(v) { if (v && !this.items.length) this.load(); },
  },
  computed: {
    isAdmin() { return canPerm('ticket.view'); },
    signedIn() { return !!store.user; },
    hasFilter() { return !!(this.kw || '').trim() || !!this.category || this.mineOnly; },
    catName() {
      const c = this.categories.find(x => x.key === this.category);
      return c ? c.name : '';
    },
  },
  methods: {
    timeAgo,
    login() { window.dispatchEvent(new CustomEvent('oj-login')); },
    async load() {
      this.loading = true;
      try {
        let q = this.status === 'all' ? '' : '&status=' + this.status;
        if (this.mineOnly) q += '&mine=1';
        if (this.category) q += '&category=' + encodeURIComponent(this.category);
        const kw = (this.kw || '').trim();
        if (kw) q += '&q=' + encodeURIComponent(kw);
        const d = await Api.get('/tickets?page=' + this.page + '&size=20' + q);
        this.items = d.items; this.total = d.total; this.pages = d.pages;
        this.counts = d.counts || {};
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    switchStatus(s) { if (this.status === s) return; this.status = s; this.page = 1; this.load(); },
    /* 列表行上的快捷「标记已回复」：不点进详情也能清队列，权限与服务端一致 */
    canMarkRow(t) {
      if (!canPerm('ticket.close')) return false;
      return t.status === 'open' || t.status === 'processing';
    },
    async markReplied(t) {
      const prev = t.status;
      try {
        const d = await Api.put('/tickets/' + t.id, { status: 'replied' });
        t.status = d.status;
        t.status_name = d.status_name;
        t.replied = true;
        t.replied_at = d.replied_at;
        t.replied_by_name = d.replied_by_name;
        // 页签数字跟着动，不必整页重载（重载会让刚点的那行跳到后面去）
        if (this.counts[prev] > 0) this.counts[prev] -= 1;
        this.counts.replied = (this.counts.replied || 0) + 1;
        toast('已标记为已回复', 'ok');
        // 正停在「待处理」页签时，这条已经不该出现在列表里了
        if (this.status !== 'all' && this.status === prev) this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
    setCategory(k) { this.category = k; this.catOpen = false; this.page = 1; this.load(); },
    /* 边打边搜：300ms 防抖，别每敲一个字就打一次接口 */
    onSearch() {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => { this.page = 1; this.load(); }, 300);
    },
    clearSearch() { this.kw = ''; this.page = 1; this.load(); },
    resetFilters() {
      this.kw = ''; this.category = ''; this.mineOnly = false; this.status = 'all';
      this.page = 1; this.load();
    },
    go(p) { this.page = p; this.load(); },
    openNew(cat) {
      // 模板里 @click="openNew" 会把事件对象传进来，只有字符串才算有效类目
      const c = typeof cat === 'string' ? cat : 'bug';
      this.form = { title: '', content: '', category: c, private: false,
                    qq: '', problem_link: '', note: '' };
      // 题目上线工单带 QQ 联系方式，属于个人信息，一律非公开
      if (c === 'probreq') this.form.private = true;
      this.modal = true;
    },
    async submit() {
      const f = this.form;
      if (f.category === 'probreq') {
        if (!f.qq.trim()) return toast('请填写 QQ 联系方式', 'err');
        if (!/^\d{5,12}$/.test(f.qq.trim())) return toast('QQ 号格式不正确', 'err');
        if (!/problem\/\d+|^\d+$/.test((f.problem_link || '').trim()))
          return toast('请填写题目链接（形如 #/problem/123）或题目编号', 'err');
        this.sending = true;
        try {
          const d = await Api.post('/tickets', {
            title: f.title.trim() || '题目上线申请',
            content: f.note.trim() || '申请把自己创建的私有题目加入主库。',
            category: 'probreq', private: true,
            form: { kind: 'probreq', qq: f.qq.trim(),
                    problem_link: f.problem_link.trim(), note: f.note.trim() },
          });
          this.modal = false;
          toast('上线申请已提交，管理员标记「已完成」后题目进入主库', 'ok');
          location.hash = '#/ticket/' + d.id;
        } catch (e) { toast(e.message, 'err'); }
        this.sending = false;
        return;
      }
      if (!f.title.trim()) return toast('请填写标题', 'err');
      if (!f.content.trim()) return toast('请描述一下问题', 'err');
      this.sending = true;
      try {
        const d = await Api.post('/tickets', { title: f.title, content: f.content,
                                               category: f.category, private: f.private });
        this.modal = false;
        toast('工单已提交', 'ok');
        location.hash = '#/ticket/' + d.id;
      } catch (e) { toast(e.message, 'err'); }
      this.sending = false;
    },
    statusCount(key) {
      if (key === 'all') return Object.values(this.counts).reduce((a, b) => a + b, 0);
      return this.counts[key] || 0;
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">工单</h1>
        <div class="page-sub">
          {{ isAdmin ? '所有用户提交的问题，按状态排序，越靠前越需要处理' : '遇到问题或想提建议，提交工单，管理员会在回复里处理' }}
        </div>
      </div>
      <button v-if="store.user" class="btn btn-primary" @click="openNew">提交工单</button>
    </div>

    <div v-if="!store.ready" style="padding:40px 0"><loading></loading></div>
    <div v-else-if="!store.user" class="card card-pad center" style="padding:56px 20px">
      <div class="empty-icon">🎫</div>
      <h3 style="margin:10px 0 6px">登录后查看工单</h3>
      <p class="text-2 text-sm">工单默认公开，也可以勾选「仅自己和管理员可见」</p>
      <button class="btn btn-primary mt-3" @click="login">登录 / 注册</button>
    </div>

    <template v-else>
      <div class="cat-bar">
        <button class="cat-pill" :class="{ on: status === 'all' }" @click="switchStatus('all')">
          全部<span class="cat-num">{{ statusCount('all') }}</span>
        </button>
        <button v-for="s in statuses" :key="s.key" class="cat-pill"
                :class="{ on: status === s.key }" @click="switchStatus(s.key)">
          {{ s.name }}<span class="cat-num">{{ statusCount(s.key) }}</span>
        </button>
        <div class="tk-filter">
          <button class="cat-pill" :class="{ on: !!category }" @click="catOpen = !catOpen">
            {{ catName || '全部类型' }} <span class="tk-caret">▾</span>
          </button>
          <div v-if="catOpen" class="tk-drop-mask" @click="catOpen = false"></div>
          <div v-if="catOpen" class="tk-drop">
            <button class="tk-drop-item" :class="{ on: !category }" @click="setCategory('')">全部类型</button>
            <button v-for="c in categories" :key="c.key" class="tk-drop-item"
                    :class="{ on: category === c.key }" @click="setCategory(c.key)">{{ c.name }}</button>
          </div>
        </div>
        <div class="tk-search">
          <input class="input" v-model="kw" @input="onSearch" @keyup.enter="onSearch"
                 placeholder="搜标题 / 内容 / 回复 / 提交人 / #编号">
          <button v-if="kw" class="tk-search-clear" @click="clearSearch" title="清空">×</button>
        </div>
      </div>

      <div v-if="hasFilter" class="tk-result-bar">
        <span>找到 <b>{{ total }}</b> 条工单<template v-if="kw">，匹配「{{ kw }}」</template><template v-if="catName">，类型：{{ catName }}</template></span>
        <button class="link-btn" @click="resetFilters">清空筛选</button>
      </div>

      <div class="card">
        <div class="card-head" style="padding:10px 16px">
          <label class="check-row" style="margin:0"><input type="checkbox" v-model="mineOnly" @change="page=1;load()">
            <span>只看我的工单</span></label>
        </div>
        <div v-for="t in items" :key="t.id" class="post-item">
          <div class="post-main">
            <div class="flex items-center gap-2">
              <span class="tk-status" :class="'tk-' + t.status">{{ t.status_name }}</span>
              <a :href="'#/ticket/' + t.id" class="post-title">{{ t.title }}</a>
              <span v-if="t.private" class="tk-private">非公开</span>
            </div>
            <div class="post-meta">
              <span>{{ t.category_name }}</span>
              <uname v-if="isAdmin || t.user_id !== (store.user && store.user.id)" :u="t"></uname>
              <span>{{ timeAgo(t.updated_at) }}</span>
            </div>
          </div>
          <div class="post-side">
            <button v-if="canMarkRow(t)" class="btn btn-sm tk-mark-btn"
                    @click.prevent.stop="markReplied(t)">标记已回复</button>
            <span v-else-if="t.replied" class="tk-mark-info" :title="'由 ' + (t.replied_by_name || '管理员') + ' 标记'">
              ✓ 已回复 · {{ t.replied_by_name || '管理员' }}
            </span>
            <div class="post-count"><b>{{ t.replies }}</b>回复</div>
          </div>
        </div>
        <div v-if="!items.length && !loading" class="empty">
          <div class="empty-icon">{{ hasFilter ? '🔍' : '🎫' }}</div>
          <template v-if="hasFilter">没有匹配的工单，换个关键词或<a href="#" @click.prevent="resetFilters">清空筛选</a></template>
          <template v-else>还没有工单</template>
        </div>
      </div>
      <pager :page="page" :pages="pages" @go="go"></pager>
    </template>

    <modal v-if="modal" title="提交工单" @close="modal = false">
      <div class="field">
        <label class="label">问题类型</label>
        <div class="cat-pick">
          <button v-for="c in categories" :key="c.key" type="button"
                  class="cat-pick-item simple" :class="{ on: form.category === c.key }"
                  @click="form.category = c.key">{{ c.name }}</button>
        </div>
      </div>
      <div v-if="form.category === 'contest'" class="notice mb-3">
        比赛申请要填起止时间、赛制与拟用题目，请到<a href="#/contests" @click="modal = false">比赛页</a>点「申请办赛」提交；
        审核通过后比赛会自动出现在比赛页。
      </div>
      <div v-else-if="form.category === 'problem'" class="notice mb-3">
        题目投稿要带完整题面和 zip 测试数据，请到<a href="#/problems" @click="modal = false">题库页</a>点「投稿题目」提交；
        审核通过后题目会直接进题库。
      </div>
      <template v-else-if="form.category === 'probreq'">
        <div class="notice mb-3">
          申请把自己<b>创建的私有题目</b>加入主库。还没有私有题目？先到
          <a href="#/contribute" @click="modal = false">投稿中心</a>的「自建题目」里创建。
          管理员标记「已完成」后题目进入主库；标记「已关闭」则不进入（已进入的会被移出并转为私有）。
        </div>
        <div class="grid grid-2 gap-3">
          <div class="field"><label class="label">QQ 联系方式 <span class="req-star">*</span></label>
            <input class="input" v-model="form.qq" maxlength="12" placeholder="审核有问题时方便联系你">
          </div>
          <div class="field"><label class="label">题目链接 <span class="req-star">*</span></label>
            <input class="input" v-model="form.problem_link" placeholder="#/problem/123（或直接填题目编号）">
          </div>
        </div>
        <div class="field">
          <label class="label">补充说明</label>
          <textarea class="textarea" rows="3" v-model="form.note"
                    placeholder="出题思路、数据说明、希望上线的时间等（选填）"></textarea>
        </div>
        <div class="hint-text">含 QQ 号的工单自动设为非公开，只有你和工单管理员能看到。</div>
      </template>
      <template v-else>
        <div class="field">
          <label class="label">标题</label>
          <input class="input" v-model="form.title" placeholder="一句话说明问题">
        </div>
        <div class="field">
          <label class="label">详细描述</label>
          <textarea class="textarea" rows="7" v-model="form.content"
                    placeholder="发生了什么、什么时间、你期望的结果是什么"></textarea>
        </div>
        <label class="check-row">
          <input type="checkbox" v-model="form.private">
          <span>设为非公开（仅我自己和管理员可见）</span>
        </label>
        <div class="hint-text mt-1">不勾选时工单对站内所有人公开，<b>请不要在正文里留手机号、密码等隐私信息</b>。</div>
      </template>
      <template #foot>
        <button class="btn" @click="modal = false">取消</button>
        <button class="btn btn-primary" :disabled="sending || form.category === 'contest' || form.category === 'problem'"
                @click="submit">{{ sending ? '提交中…' : '提交' }}</button>
      </template>
    </modal>
  </div>`,
};

/* ---------------------------- 工单详情 ---------------------------- */
const TicketView = {
  props: { id: [String, Number] },
  data() { return { loading: true, t: null, content: '', sending: false, err: '',
                    reviewing: false, marking: false }; },
  computed: {
    isAdmin() { return canPerm('ticket.view'); },
    canClose() { return canPerm('ticket.close'); },
    isAuthor() { return !!(this.t && store.user && this.t.user_id === store.user.id); },
    signedIn() { return !!store.user; },
    /* 「标记为已回复」什么时候可点：不是已回复、已完成、已关闭。
       作者本人也能标（表示我这边确认过了），但列表上会写明是作者标的。 */
    canMarkReplied() {
      if (!this.t) return false;
      if (['replied', 'done', 'closed'].includes(this.t.status)) return false;
      return this.canClose || this.isAuthor;
    },
    /* 非公开开关谁能用：提交人本人或有工单处理权限的人 */
    canTogglePrivate() {
      if (!this.t || !store.user) return false;
      return this.isAdmin || canPerm('ticket.close') || this.t.user_id === store.user.id;
    },
    formFields() {
      const f = (this.t && this.t.form) || {};
      const kind = f.kind;
      if (kind === 'probreq') {
        const pr = f.problem || {};
        const rows = [
          ['QQ 联系方式', f.qq],
          ['关联题目', pr.id ? (pr.code + ' ' + (pr.title || '')) : (f.problem_link || ('#' + (f.problem_id || 0)))],
          ['题目状态', pr.id ? (pr.visible ? '已在主库（公开）' : '私有（仅作者可见）') : '题目已不存在'],
        ];
        if (f.note) rows.push(['补充说明', f.note]);
        return { title: '题目上线申请', rows };
      }
      if (kind === 'problem') {
        const rows = [
          ['题目难度', f.difficulty], ['标签', f.tags],
          ['时间限制', f.time_limit ? f.time_limit + ' ms' : ''],
          ['内存限制', f.memory_limit ? f.memory_limit + ' MB' : ''],
          ['判题模式', compareModeName(f.compare_mode) + (f.partial ? ' · 部分分' : '')],
          ['测试数据', (f.data && f.data.cases) ? f.data.cases + ' 组（已上传压缩包）' : '未上传'],
        ];
        return { title: '题目投稿内容', rows };
      }
      if (kind === 'contest') {
        const rows = [
          ['赛制', f.rule],
          ['开始时间', f.start_at ? fmtTime(f.start_at) : ''],
          ['结束时间', f.end_at ? fmtTime(f.end_at) : ''],
          ['拟用题目', (f.problem_ids || []).length ? f.problem_ids.length + ' 道（题库中已有题目）' : '待定'],
        ];
        return { title: '比赛申请内容', rows };
      }
      return null;
    },
    reviewDone() { return (this.t && this.t.form && this.t.form.review) || null; },
  },
  watch: {
    signedIn(v) { if (v) this.load(); },
  },
  async created() {
    if (store.ready && store.user) await this.load();
    else this.loading = false;
  },
  methods: {
    timeAgo,
    login() { window.dispatchEvent(new CustomEvent('oj-login')); },
    async load() {
      try { this.t = await Api.get('/tickets/' + this.id); this.err = ''; }
      catch (e) { this.err = e.message || '工单不存在'; }
      this.loading = false;
    },
    async reply() {
      if (!this.content.trim()) return toast('回复内容不能为空', 'err');
      this.sending = true;
      try {
        await Api.post('/tickets/' + this.id + '/replies', { content: this.content });
        this.content = '';
        await this.load();
        toast('已回复', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.sending = false;
    },
    async setStatus(status) {
      const label = { replied: '已标记为已回复', processing: '已标记为处理中',
                      done: '工单已完成', closed: '工单已关闭', open: '工单已重新打开' }[status] || '状态已更新';
      // 题目上线工单的两个关键动作都要先讲清楚后果，再让管理员点下去
      if (this.t.kind === 'probreq' && status === 'done'
          && !confirm('标记「已完成」后，关联的私有题目会立即进入主库并对所有人公开，确定？')) return;
      if (this.t.kind === 'probreq' && status === 'closed') {
        const p = this.t.form && this.t.form.problem;
        const msg = p && p.visible
          ? '关闭后关联题目会被移出主库并转为私有（先完成后关闭 = 先进入、后移除），确定？'
          : '关闭后这道题不会进入主库，确定？';
        if (!confirm(msg)) return;
      }
      if (status === 'replied') this.marking = true;
      try {
        await Api.put('/tickets/' + this.id, { status });
        await this.load();
        toast(label, 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.marking = false;
    },
    async togglePrivate() {
      try {
        const d = await Api.put('/tickets/' + this.id, { private: !this.t.private });
        this.t.private = d.private;
        toast(d.private ? '已设为非公开，只有提交人和管理员能看' : '已设为公开', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    async review(action) {
      let note = '';
      if (action === 'reject') {
        note = prompt('驳回原因（申请人会看到，请写清楚）：') || '';
        if (!note.trim()) return;
      } else if (!confirm('通过后会立即创建对应的' + (this.t.kind === 'problem' ? '题目' : '比赛') + '，确定？')) {
        return;
      }
      this.reviewing = true;
      try {
        const d = await Api.post('/tickets/' + this.id + '/review', { action, note });
        await this.load();
        if (d.action === 'approve') {
          toast('已通过并创建' + (this.t.kind === 'problem'
            ? '题目 ' + (d.code || '') : '比赛'), 'ok');
        } else {
          toast('已驳回', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); }
      this.reviewing = false;
    },
  },
  template: `
  <div v-if="loading || !store.ready"><loading></loading></div>
  <div v-else-if="!store.user" class="card card-pad center" style="padding:56px 20px">
    <div class="empty-icon">🔒</div>
    <h3 style="margin:10px 0 6px">请先登录</h3>
    <button class="btn btn-primary mt-3" @click="login">登录</button>
  </div>
  <div v-else-if="err" class="card card-pad center" style="padding:56px 20px">
    <div class="empty-icon">🔍</div>
    <h3 style="margin:10px 0 6px">{{ err }}</h3>
    <p class="text-sm text-3" style="margin:0">这个工单可能已被删除、处于非公开状态，或者不属于你的账号。</p>
    <a href="#/tickets" class="btn mt-3">返回工单列表</a>
  </div>
  <div v-else-if="t">
    <div class="flex items-center gap-2 mb-3 text-sm text-3">
      <a href="#/tickets">工单</a><span>/</span><span>#{{ t.id }}</span>
      <button v-if="canTogglePrivate" class="btn btn-sm ml-auto" @click="togglePrivate">
        {{ t.private ? '设为公开' : '设为非公开' }}
      </button>
    </div>
    <div class="card mb-4">
      <div class="card-pad" style="border-bottom:1px solid var(--border)">
        <div class="flex items-center gap-2">
          <span class="tk-status" :class="'tk-' + t.status">{{ t.status_name }}</span>
          <span class="cat-tag cat-general">{{ t.category_name }}</span>
          <span v-if="t.private" class="tk-private">非公开 · 仅提交人与管理员可见</span>
        </div>
        <h1 style="font-size:20px;letter-spacing:-.02em;margin-top:8px">{{ t.title }}</h1>
        <div class="post-meta mt-2">
          <span class="flex items-center gap-2">
            <avatar :name="t.nickname || t.username" size="sm" :src="(t || {}).avatar"></avatar>
            <uname :u="t"></uname>
            <span v-if="t.role && t.role !== 'user'" class="role-tag" :class="'rt-' + t.role">{{ roleName(t.role) }}</span>
          </span>
          <span>{{ timeAgo(t.created_at) }}</span>
        </div>
      </div>
      <div class="card-pad"><md-view :text="t.content"></md-view></div>

      <!-- 申报内容：题目投稿 / 比赛申请 -->
      <div class="card-pad" v-if="formFields" style="border-top:1px solid var(--border);background:var(--bg-soft)">
        <div class="card-title mb-2">{{ formFields.title }}</div>
        <div class="form-grid">
          <div v-for="r in formFields.rows.filter(x => x[1])" :key="r[0]" class="form-grid-row">
            <span class="text-3">{{ r[0] }}</span><b>{{ r[1] }}</b>
          </div>
        </div>
        <div v-if="t.kind === 'problem'" class="mt-2">
          <div class="text-xs text-3 mb-1">题目描述（Markdown）</div>
          <md-view :text="t.form.description || ''"></md-view>
          <div v-for="(s, i) in (t.form.samples || [])" :key="'s' + i" class="mt-2">
            <div class="text-xs text-3">样例 #{{ i + 1 }}</div>
            <div class="grid grid-2 gap-2">
              <pre class="mono text-xs" style="background:var(--bg-elev);border:1px solid var(--border);border-radius:8px;padding:8px;white-space:pre-wrap">{{ s.input }}</pre>
              <pre class="mono text-xs" style="background:var(--bg-elev);border:1px solid var(--border);border-radius:8px;padding:8px;white-space:pre-wrap">{{ s.output }}</pre>
            </div>
          </div>
        </div>
        <div v-else-if="t.kind === 'contest'" class="mt-2 text-sm text-2" style="white-space:pre-wrap">{{ t.form.description }}</div>

        <!-- 题目上线：题目直达入口 + 入库 / 移出记录 -->
        <div v-if="t.kind === 'probreq' && t.form.problem" class="mt-2 flex items-center gap-2 flex-wrap">
          <a class="btn btn-sm" :href="'#/problem/' + t.form.problem.id">
            查看题目 {{ t.form.problem.code }}</a>
          <span v-if="t.form.problem.visible" class="ct-state st-approved">已在主库</span>
          <span v-else class="ct-state st-pending">私有</span>
          <span v-if="t.form.publish && t.form.publish.action === 'in'" class="text-xs text-3">
            由 {{ t.form.publish.by }} 于 {{ timeAgo(t.form.publish.at) }} 放入主库
          </span>
          <span v-else-if="t.form.publish && t.form.publish.action === 'out'" class="text-xs text-3">
            由 {{ t.form.publish.by }} 于 {{ timeAgo(t.form.publish.at) }} 移出主库并转为私有
          </span>
        </div>

        <div v-if="reviewDone" class="notice mt-3" :class="reviewDone.action === 'approve' ? '' : 'notice-warn'">
          <template v-if="reviewDone.action === 'approve'">
            已通过<template v-if="reviewDone.problem_id">，题目 <a :href="'#/problem/' + reviewDone.problem_id">查看</a></template><template v-else-if="reviewDone.contest_id">，比赛 <a :href="'#/contest/' + reviewDone.contest_id">查看</a></template>
          </template>
          <template v-else>未通过：{{ reviewDone.note }}</template>
        </div>
        <div v-else-if="t.can_review && t.status !== 'closed'" class="flex gap-2 mt-3">
          <button class="btn btn-primary btn-sm" :disabled="reviewing" @click="review('approve')">通过并创建</button>
          <button class="btn btn-danger btn-sm" :disabled="reviewing" @click="review('reject')">驳回</button>
        </div>
      </div>

      <div class="card-pad tk-actions">
        <!-- 处理人/作者的操作区。按钮按角色分两组，普通围观者一个字都不显示。 -->
        <button v-if="canMarkReplied" class="btn btn-sm btn-primary tk-mark-main"
                :disabled="marking" @click="setStatus('replied')">
          {{ marking ? '标记中…' : '标记为已回复' }}
        </button>
        <template v-if="canClose">
          <!-- 题目上线工单：标记已完成 = 私有题进入主库 -->
          <button v-if="t.kind === 'probreq' && t.status !== 'done' && t.status !== 'closed'"
                  class="btn btn-sm btn-primary" :disabled="marking"
                  title="标记后关联私有题目立即进入主库"
                  @click="setStatus('done')">已完成（题目入主库）</button>
          <button v-if="t.kind === 'probreq' && t.status === 'done'"
                  class="btn btn-sm" :disabled="marking"
                  title="退回处理中：题目保持公开，之后关闭才会移出主库"
                  @click="setStatus('open')">重新打开</button>
          <button v-if="t.status !== 'processing' && t.status !== 'closed' && t.kind !== 'probreq'"
                  @click="setStatus('processing')" class="btn btn-sm">标记处理中</button>
          <button v-if="t.status !== 'closed'" class="btn btn-sm"
                  @click="setStatus('closed')">
            {{ t.kind === 'probreq' ? '关闭（题目移出主库 / 不进入）' : '关闭工单' }}
          </button>
          <button v-if="t.status === 'closed' && t.kind !== 'probreq'" class="btn btn-sm"
                  @click="setStatus('open')">重新打开</button>
        </template>
        <button v-else-if="isAuthor && t.status !== 'closed'" class="btn btn-sm"
                @click="setStatus('closed')">我解决了，关闭工单</button>
        <span v-if="t.replied" class="tk-replied-by">
          <span class="tk-replied-dot"></span>
          <b>{{ t.replied_by_name || '管理员' }}</b>
          <template v-if="t.replied_by === (store.user && store.user.id)">（你）</template>
          于 {{ timeAgo(t.replied_at) }}标记为{{ t.status === 'done' ? '已完成' : '已回复' }}
        </span>
        <span v-else-if="isAuthor" class="tk-await-hint">还没人回复这张工单，管理员处理后会在这里留下记录</span>
      </div>
    </div>

    <div class="card mb-4">
      <div class="card-head"><div class="card-title">处理记录 <span class="tab-badge">{{ t.replies.length }}</span></div></div>
      <div>
        <div v-for="r in t.replies" :key="r.id" class="post-item">
          <avatar :name="r.nickname || r.username" :src="(r || {}).avatar"></avatar>
          <div class="post-main">
            <div class="flex items-center gap-2">
              <b style="font-size:13px"><uname :u="r"></uname></b>
              <span v-if="r.role && r.role !== 'user'" class="role-tag" :class="'rt-' + r.role">{{ roleName(r.role) }}</span>
              <span class="text-xs text-3">{{ timeAgo(r.created_at) }}</span>
            </div>
            <md-view :text="r.content" class="mt-2"></md-view>
          </div>
        </div>
        <div v-if="!t.replies.length" class="empty">还没有回复，管理员会尽快处理</div>
      </div>
    </div>

    <div class="card card-pad" v-if="t.status !== 'closed'">
      <div class="card-title mb-3">补充说明</div>
      <textarea class="textarea" rows="4" v-model="content" placeholder="补充信息、或回复管理员…"></textarea>
      <div class="flex gap-2 mt-3">
        <button class="btn btn-primary" :disabled="sending" @click="reply">{{ sending ? '发送中…' : '回复' }}</button>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 管理后台 ---------------------------- */
/* 后台标签页与权限点的对应关系：看不到对应权限就不渲染这个页签 */
// perm 可以是数组：拿到其中任意一项就能看到这个页签。
// 一页里能做什么，由页内的按钮各自再判一次权限。
const TABS = [
  { key: 'problems', label: '题目管理',
    perm: ['problem.view', 'problem.create', 'problem.edit', 'problem.publish',
           'problem.delete', 'testcase.view', 'testcase.edit', 'judge.rejudge'] },
  { key: 'users', label: '成员管理', perm: 'user.view' },
  { key: 'pms', label: '私信监控', perm: 'pm.view' },
  { key: 'contests', label: '比赛管理', perm: ['contest.create', 'contest.edit', 'contest.delete'] },
  { key: 'ann', label: '公告', perm: ['announcement.create', 'announcement.delete'] },
  { key: 'tickets', label: '工单', perm: 'ticket.view' },
  { key: 'system', label: '系统', perm: 'system.view' },
];

const AdminView = {
  components: { Pager, DiffTag },
  // 独立后台页（admin.html）会以 embedded 模式挂载，此时左侧竖排导航接管页签切换，
  // 隐藏本组件自带的 page-head 和横排页签；前台 #/admin 仍保持原样兼容。
  props: {
    embedded: { type: Boolean, default: false },
    initialTab: { type: String, default: '' },
  },
  data() {
    return {
      tab: 'problems', problems: [], users: [], announcements: [], contests: [],
      // ---- 题目管理：服务端分页（每页 50 条），搜索/难度/上架状态都走接口
      apQ: '', apDiff: '', apPub: '', apPage: 1, apPages: 1, apTotal: 0,
      apPubTotal: 0, apLoading: false, apTimer: null,
      // ---- 成员管理：同样服务端分页（每页 50 条），搜索用户名/昵称/邮箱/ID
      upPage: 1, upPages: 1, upTotal: 0, upLoading: false, upTimer: null,
      editing: null, tcEdit: null, saving: false, meta: { difficulties: [], languages: [] },
      dataToken: '', dataInfo: null, dataUploading: false, tcManual: false,
      newAnn: { title: '', content: '' },
      newContest: { title: '', description: '', start: '', end: '', rule: 'ACM', ids: [] },
      // 比赛选题：题库几千题，不能靠一张前 100 题的清单勾——搜索 + 标签/难度分类 + 分页加载 + 已选清单
      cp: { q: '', diff: '', tag: '', page: 1, results: [], total: 0, busy: false, loaded: false },
      cpTags: [],
      picked: [],
      q: '',
      tickets: [], ticketCounts: {},
      // 后台工单：搜索 / 状态 / 类型 / 分页，全走同一个 /api/tickets
      tkQ: '', tkStatus: '', tkCat: '', tkPage: 1, tkPages: 1, tkTotal: 0, tkTimer: null,
      pendReviews: 0,
      runtime: null, stopText: '', stopping: false, dead: false,
      mail: null, mailForm: {}, mailBusy: false, testTo: '', testBusy: false,
      diagRes: null, diagBusy: false,
      // ---- 数据导入
      importBusy: false, importRes: null,
      // ---- 数据库备份
      backups: [], backupBusy: false, backupDir: '',
      // ---- 成员管理
      uq: '', uRole: '',
      // ---- 私信监控
      pmQ: '', pmPage: 1, pmPages: 1, pmTotal: 0, pmItems: [], pmLoading: false,
      pmUserId: 0, pmTimer: null,
      permCatalog: { groups: [], permissions: [], roles: [], templates: {}, assignable_roles: [] },
      editUser: null, editOrig: null, pwReset: '', userSaving: false,
      newUser: null, newUserBusy: false, banReason: '', banDays: 7,
      // 批量开号：一行一个「用户名 密码」，密码可省略由系统生成
      userFormMode: 'one', batchUsers: null,
      // 标签编辑器：草稿输入、初始快照（判断是否真的改过）、可选预设与调色板
      tagDraft: '', editOrigTags: '', editOrigColor: '',
      tagPresets: [], palette: [],
      audit: [],
    };
  },
  watch: {
    // 独立后台页左侧导航切换页签时同步过来
    initialTab(v) { if (v) this.tab = v; },
    // 切到对应页签才去拉数据，平时不浪费请求（前后台两套导航共用这一处）
    tab(v) {
      if (v === 'contests' && !this.cp.loaded) this.loadCP(true);
      if (v === 'pms') this.loadPMs();
      if (v === 'tickets') this.loadTickets();
      if (v === 'system') { this.loadRuntime(); this.loadBackups(); }
    },
  },
  async created() {
    this.meta = await Api.get('/meta').catch(() => ({ difficulties: [], languages: [] }));
    // 支持 #/admin?tab=system 直接定位到某个标签页
    const m = /[?&]tab=([a-z]+)/.exec(location.hash || '');
    const explicit = !!(m && ['problems', 'users', 'pms', 'contests', 'ann', 'tickets', 'system'].includes(m[1]));
    if (explicit) this.tab = m[1];
    else if (this.initialTab) this.tab = this.initialTab;
    await this.loadAll();
    // 登录态可能晚于视图创建才恢复，这时 firstTab() 拿到的权限是空的，补一次
    if (!explicit && !this.initialTab) this.tab = this.firstTab();
    if (this.tab === 'contests') this.loadCP(true);
    if (this.tab === 'pms') this.loadPMs();
    if (this.tab === 'system') {
      const pre = window.__BOOT__ && window.__BOOT__['/api/admin/runtime'];
      if (pre) this.runtime = pre;
      else this.loadRuntime();
      if (this.can('system.config')) this.loadSettings();
    }
    // 题目页的「编辑此题」会带着 ?edit=<id> 跳过来，这里直接把编辑弹窗打开
    const em = /[?&]edit=(\d+)/.exec(location.hash || '');
    if (em && this.can(['problem.edit', 'problem.view', 'problem.create'])) {
      // 目标题不一定在当前页上（列表已分页），所以直接按 id 打开，不依赖 problems
      this.editProblem({ id: Number(em[1]) });
    }
  },
  computed: {
    // 只有拿到对应权限点才显示标签页，否则点进去全是 403，看着像坏了
    visibleTabs() {
      return TABS.filter(t => this.can(t.perm));
    },
    permGroups() {
      const out = [];
      for (const g of this.permCatalog.groups || []) {
        const items = (this.permCatalog.permissions || []).filter(p => p.group === g.key);
        if (items.length) out.push({ ...g, items });
      }
      return out;
    },
    editCustomCount() {
      const u = this.editUser;
      return u ? (u.permsAdd.length + u.permsDel.length) : 0;
    },
    /* 快选区只显示这个人还没有的标签（Vue 3 里 v-for 与 v-if 不能同元素） */
    availablePresets() {
      const u = this.editUser;
      if (!u) return [];
      return (this.tagPresets || []).filter(p => !u.tags.some(t => t.t === p.t));
    },
  },
  methods: {
    fmtTime, timeAgo, diffIdx(d) { return diffIndex(d); },
    firstTab() {
      const t = TABS.find(t => this.can(t.perm));
      return t ? t.key : 'users';
    },
    async loadAll() {
      // 逐项容错：版主只有 user.view，不能因为 /problems 之类失败就整页空白
      const [a, c] = await Promise.all([
        Api.get('/announcements').catch(() => ({ items: [] })),
        Api.get('/contests').catch(() => ({ items: [] })),
      ]);
      this.announcements = a.items || [];
      this.contests = c.items || [];
      // 题目 / 成员两张表都改服务端分页，各拉各的第一页，互不牵连
      if (this.can(TABS[0].perm)) this.loadAdminProblems();
      if (this.can('user.view')) {
        this.loadAdminUsers();
        this.loadPermCatalog();
        this.loadAudit();
        this.loadTagOptions();
      }
      if (this.can('ticket.view')) this.loadTickets();
    },

    // ------------------------------ 题目管理（服务端分页，每页 50）
    async loadAdminProblems() {
      this.apLoading = true;
      const qs = new URLSearchParams({ page: this.apPage });
      if (this.apQ.trim()) qs.set('q', this.apQ.trim());
      if (this.apDiff) qs.set('difficulty', this.apDiff);
      if (this.apPub) qs.set('published', this.apPub);
      try {
        const d = await Api.get('/admin/problems?' + qs.toString());
        this.problems = d.items || [];
        this.apTotal = d.total || 0;
        this.apPages = d.pages || 1;
        this.apPubTotal = d.published_total || 0;
        // 删到当前页空了就往前翻一页，别让人对着空白表格
        if (!this.problems.length && this.apPage > 1) {
          this.apPage--;
          return this.loadAdminProblems();
        }
      } catch (e) {
        this.problems = [];
        toast(e.message, 'err');
      }
      this.apLoading = false;
    },
    apSearch() {
      clearTimeout(this.apTimer);
      this.apTimer = setTimeout(() => { this.apPage = 1; this.loadAdminProblems(); }, 300);
    },
    apFilter() { this.apPage = 1; this.loadAdminProblems(); },
    apGo(p) { this.apPage = p; this.loadAdminProblems(); },

    // ------------------------------ 成员管理（服务端分页，每页 50）
    async loadAdminUsers() {
      this.upLoading = true;
      const qs = new URLSearchParams({ page: this.upPage });
      if ((this.uq || '').trim()) qs.set('q', this.uq.trim());
      if (this.uRole) qs.set('role', this.uRole);
      try {
        const d = await Api.get('/admin/users?' + qs.toString());
        this.users = d.items || [];
        this.upTotal = d.total || 0;
        this.upPages = d.pages || 1;
        if (!this.users.length && this.upPage > 1) {
          this.upPage--;
          return this.loadAdminUsers();
        }
      } catch (e) {
        this.users = [];
        toast(e.message, 'err');
      }
      this.upLoading = false;
    },
    upSearch() {
      clearTimeout(this.upTimer);
      this.upTimer = setTimeout(() => { this.upPage = 1; this.loadAdminUsers(); }, 300);
    },
    upFilter() { this.upPage = 1; this.loadAdminUsers(); },
    upGo(p) { this.upPage = p; this.loadAdminUsers(); },
    async loadTagOptions() {
      try {
        const d = await Api.get('/user-tags');
        this.tagPresets = (d.items || []).map(t => ({ t: t.t, c: t.c }));
        this.palette = d.palette || [];
      } catch (e) { /* 没有标签接口也不影响成员管理 */ }
    },
    async loadPermCatalog() {
      try { this.permCatalog = await Api.get('/admin/permissions'); }
      catch (e) { /* 没 user.view 就不需要 */ }
    },
    async loadAudit() {
      try {
        const d = await Api.get('/admin/audit');
        this.audit = d.items || [];
      } catch (e) { this.audit = []; }
    },
    auditText(a) {
      const who = a.actor_name + ' ' + a.action;
      const target = a.target_name ? ' → ' + a.target_name : '';
      const detail = a.detail ? '（' + a.detail + '）' : '';
      return who + target + detail;
    },

    // ------------------------------ 成员管理
    openUser(u) {
      const tags = (u.tags || (u.tag ? [{ t: u.tag, c: '' }] : [])).map(t => ({ ...t }));
      this.editUser = {
        ...u,
        tag: u.tag || '',
        tags,
        name_color: u.name_color || '',
        // 站长不能被别人改标签；同级别的管理员之间可以互改（与服务端规则一致）
        tagEditable: u.role !== 'owner' && u.renameable !== false,
        permsAdd: (u.perms_add || []).slice(),
        permsDel: (u.perms_del || []).slice(),
      };
      this.editOrig = JSON.parse(JSON.stringify(u));
      // 记快照：保存时只提交真正改过的字段，避免「点开看一眼」也写一条审计
      this.editOrigTags = JSON.stringify(tags);
      this.editOrigColor = u.name_color || '';
      this.tagDraft = '';
      this.banReason = u.ban_reason || '';
      this.banDays = 7;
      this.pwReset = '';
    },
    closeUser() {
      this.editUser = null; this.editOrig = null; this.pwReset = '';
      this.banReason = ''; this.tagDraft = '';
    },

    // ------------------------------ 标签编辑
    addTag(text, color) {
      const u = this.editUser;
      if (!u) return;
      const raw = text === undefined ? this.tagDraft : text;
      const t = String(raw || '').trim().slice(0, 12);
      if (!t) return;
      if (u.tags.length >= 5) return toast('最多 5 个标签，先删掉一个', 'err');
      if (u.tags.some(x => x.t === t)) return toast('「' + t + '」已经有了', 'err');
      u.tags.push({ t, c: color || '' });
      if (text === undefined) this.tagDraft = '';
    },
    removeTag(i) { this.editUser.tags.splice(i, 1); },
    hasTag(t) { return this.editUser.tags.some(x => x.t === t); },
    /* 点标签上的小圆点循环换色：默认色 → 金 → 紫 → 青 → 红 → 橙 → 绿 → 蓝 → 灰 → 棕 → 默认 */
    nextTagColor(i) {
      const keys = [''].concat((this.palette || []).map(c => c.key));
      const cur = this.editUser.tags[i].c || '';
      const at = keys.indexOf(cur);
      this.editUser.tags[i].c = keys[(at + 1) % keys.length];
    },
    tagColorName(c) {
      const hit = (this.palette || []).find(p => p.key === c);
      return hit ? hit.label + '色' : '默认';
    },

    // ------------------------------ 站点设置（邮件与限流）
    async loadSettings() {
      try {
        const d = await Api.get('/admin/settings');
        this.mail = d.mail;
        this.mailForm = { ...d.values };
        this.testTo = d.mail.from || '';
      } catch (e) { toast(e.message, 'err'); }
    },
    async saveSettings() {
      if (this.mailBusy) return;
      this.mailBusy = true;
      try {
        const r = await Api.put('/admin/settings', this.mailForm);
        toast('已保存' + (r.changed && r.changed.length ? '：' + r.changed.join('、') : ''), 'ok');
        await this.loadSettings();
      } catch (e) { toast(e.message, 'err'); }
      this.mailBusy = false;
    },
    async testMail() {
      if (this.testBusy) return;
      this.testBusy = true;
      try {
        const r = await Api.post('/admin/mail-test', { to: this.testTo });
        toast('测试邮件已发给 ' + r.to, 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.testBusy = false;
    },
    // 常见邮箱服务商：一键填好服务器 / 端口 / 加密方式，
    // 少一步手填就少一次「端口填错所以一直超时」
    stepName(s) {
      return { dns: '域名解析', tcp: 'TCP 连通', greeting: 'SMTP 握手',
               tls: '传输加密', auth: '账号登录' }[s] || s;
    },
    applyMailPreset(key) {
      const P = {
        qq: { host: 'smtp.qq.com', port: '465', tls: 'ssl' },
        'qq-ex': { host: 'smtp.exmail.qq.com', port: '465', tls: 'ssl' },
        '163': { host: 'smtp.163.com', port: '465', tls: 'ssl' },
        gmail: { host: 'smtp.gmail.com', port: '587', tls: 'starttls' },
        outlook: { host: 'smtp-mail.outlook.com', port: '587', tls: 'starttls' },
        resend: { host: 'smtp.resend.com', port: '465', tls: 'ssl' },
        sendgrid: { host: 'smtp.sendgrid.net', port: '587', tls: 'starttls' },
      }[key];
      if (!P) return;
      this.mailForm['mail.host'] = P.host;
      this.mailForm['mail.port'] = P.port;
      this.mailForm['mail.tls'] = P.tls;
      this.diagRes = null;
    },
    async diagMail() {
      if (this.diagBusy) return;
      this.diagBusy = true;
      this.diagRes = null;
      try {
        // 用表单里的值体检，不必先保存——省得「存一半配置」把线上发信弄坏
        this.diagRes = await Api.post('/admin/mail-diag', {
          host: this.mailForm['mail.host'], port: this.mailForm['mail.port'],
          tls: this.mailForm['mail.tls'], user: this.mailForm['mail.user'],
          pass: this.mailForm['mail.pass'] || '',
        });
      } catch (e) { toast(e.message, 'err'); }
      this.diagBusy = false;
    },

    // ------------------------------ 数据导入（换库不换数据时把本地库搬上来）
    async doImport(dry) {
      if (this.importBusy) return;
      const el = this.$refs.importFile;
      const f = el && el.files && el.files[0];
      if (!f) return toast('先选一个 .db 数据库文件', 'err');
      this.importBusy = true;
      try {
        // 云平台的 WAF 会直接拦掉「Content-Type 是二进制」的 .db 上传（回 403 拦截页），
        // 所以这里把文件读成 base64 塞进 JSON 再发，后端两种都认。
        const b64 = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
          fr.onerror = () => reject(new Error('读取文件失败'));
          fr.readAsDataURL(f);
        });
        const d = await Api.post('/admin/import-db' + (dry ? '?dry=1' : ''), { db: b64 });
        this.importRes = d;
        toast(dry ? ('预演：将新增 ' + d.added + ' 行')
                  : ('已导入，新增 ' + d.added + ' 行'), 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.importBusy = false;
    },

    // ------------------------------ 数据库备份
    // 服务每次启动都会自动存一份；这里既能手动打点，也能把旧的下载下来。
    async loadBackups() {
      try {
        const d = await Api.get('/admin/backups');
        this.backups = d.items || [];
        this.backupDir = d.dir || '';
      } catch (e) { /* 没权限就算了 */ }
    },
    async backupNow() {
      if (this.backupBusy) return;
      this.backupBusy = true;
      try {
        const d = await Api.post('/admin/backups', {});
        toast('已备份：' + d.name, 'ok');
        await this.loadBackups();
      } catch (e) { toast(e.message, 'err'); }
      this.backupBusy = false;
    },
    downloadBackup(b) {
      window.open(Api.fileUrl('/admin/backups/' + encodeURIComponent(b.name)), '_blank');
    },
    sizeText(n) {
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      return Math.max(1, Math.round(n / 1024)) + ' KB';
    },

    // ------------------------------ 新建成员
    openCreateUser() {
      this.newUser = { username: '', nickname: '', password: '', email: '', tag: '', role: 'user' };
      this.newUserBusy = false;
      this.userFormMode = 'one';
      this.batchUsers = null;
    },
    /* 随机密码：去掉易混字符（0/O、1/l/I），抄写告知本人时少出错 */
    genPassword(len) {
      const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
      const digits = '23456789';
      const cs = letters + digits;
      const n = Math.max(10, len || 10);
      let buf = null;
      try {
        buf = new Uint32Array(n + 2);
        (window.crypto || window.msCrypto).getRandomValues(buf);
      } catch (e) { buf = null; }
      const pick = i => {
        const idx = buf ? buf[i] % cs.length : Math.floor(Math.random() * cs.length);
        return cs[idx];
      };
      let s = '';
      for (let i = 0; i < n; i++) s += pick(i);
      // 新密码策略要求「字母 + 数字」两类都有。这个字符集里字母 50 个、数字 8 个，
      // 10 位纯字母的概率约 23%，不补一位就会被后端拒掉（用户点了「随机」却建号失败，
      // 很难自己看出原因）。这里直接把最后两位钉死成一位字母、一位数字。
      const rnd = i => {
        const idx = buf ? buf[i] % 1e9 : Math.floor(Math.random() * 1e9);
        return idx;
      };
      const posA = rnd(n) % n;
      let posB = rnd(n + 1) % n;
      if (posB === posA) posB = (posA + 1) % n;
      const arr = s.split('');
      arr[posA] = letters[rnd(n) % letters.length];
      arr[posB] = digits[rnd(n + 1) % digits.length];
      return arr.join('');
    },
    fillRandomPassword() {
      if (!this.newUser) return;
      this.newUser.password = this.genPassword(10);
    },
    switchUserForm(mode) {
      this.userFormMode = mode;
      if (mode === 'batch' && !this.batchUsers) {
        this.batchUsers = { text: '', role: 'user', busy: false,
                            done: null, results: [], fails: [] };
      }
    },
    /* 批量开号：一行一个，格式「用户名」或「用户名 密码」（空格/逗号/制表符都认）。
       密码省略就自动生成，结束后列一张「用户名 → 密码」清单供抄写线下告知。 */
    async createUsersBatch() {
      const b = this.batchUsers;
      if (!b || b.busy) return;
      const lines = (b.text || '').split('\n').map(l => l.trim())
        .filter(l => l && !l.startsWith('#'));
      if (!lines.length) return toast('请先在框里粘贴名单，一行一个', 'err');
      b.busy = true; b.done = null; b.results = []; b.fails = [];
      for (const line of lines) {
        const parts = line.split(/[\s,，\t]+/).filter(Boolean);
        const username = (parts[0] || '').trim();
        const password = parts[1] ? parts[1].trim() : this.genPassword(10);
        if (!username) { b.fails.push({ line, why: '没有用户名' }); continue; }
        try {
          await Api.post('/admin/users', { username, password, role: b.role });
          b.results.push({ username, password });
        } catch (e) {
          b.fails.push({ line, why: e.message || '创建失败' });
        }
      }
      b.done = { total: lines.length, ok: b.results.length, fail: b.fails.length };
      b.busy = false;
      await this.loadAll();
      toast('批量开号完成：成功 ' + b.results.length + ' / ' + lines.length, b.fails.length ? 'err' : 'ok');
    },
    copyBatchResult() {
      const b = this.batchUsers;
      if (!b || !b.results.length) return;
      const text = b.results.map(r => r.username + ' ' + r.password).join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => toast('已复制，粘贴到本地文件保存', 'ok'),
          () => toast('复制失败，请手动选择文本复制', 'err'));
      } else {
        toast('浏览器不支持自动复制，请手动选择', 'err');
      }
    },
    async createUser() {
      const f = this.newUser;
      if (!f.username.trim()) return toast('请填写用户名', 'err');
      if ((f.password || '').length < 8) return toast('密码至少 8 位', 'err');
      if (!(/[0-9]/.test(f.password) && /[A-Za-z]/.test(f.password))
          && f.password.length < 16) {
        return toast('密码请至少包含字母和数字（或长于 16 位）', 'err');
      }
      this.newUserBusy = true;
      try {
        const d = await Api.post('/admin/users', f);
        this.newUser = null;
        toast('已创建成员 ' + d.user.username, 'ok');
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
      this.newUserBusy = false;
    },

    // ------------------------------ 头像锁定
    async setAvatarLock(u, lock) {
      if (!u) return;
      if (lock && !confirm('确定停用「' + (u.nickname || u.username) + '」的头像？已上传的头像会被清除。')) return;
      try {
        const r = await Api.put('/admin/users/' + u.id, { avatar_locked: lock ? 1 : 0 });
        toast('已' + (lock ? '停用其头像功能' : '恢复其头像功能')
              + (r.changed && r.changed.length ? '：' + r.changed.join('、') : ''), 'ok');
        if (this.editUser && this.editUser.id === u.id) {
          this.editUser = { ...this.editUser, avatar_locked: !!lock, avatar: lock ? '' : this.editUser.avatar };
        }
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
    },

    // ------------------------------ 禁言 / 解除禁言
    async setMuted(u, mute) {
      if (!u) return;
      let days = 7, reason = '';
      if (mute) {
        const d = prompt('禁言「' + (u.nickname || u.username) + '」多少天？（0 = 永久，到点自动解除）', '7');
        if (d === null) return;
        days = Math.max(0, parseInt(d, 10) || 0);
        reason = (prompt('禁言原因（会展示给本人）：', '在讨论区发布不当内容') || '').trim();
        const span = days ? days + ' 天后自动解除' : '直到管理员解除';
        if (!confirm('确定禁言？\n期间该成员不能发私信、发帖、回帖、发题解，但仍可登录、做题、提交工单。\n'
                     + '原因：' + (reason || '（未填写）') + '\n' + span)) return;
      }
      try {
        const r = await Api.put('/admin/users/' + u.id, {
          muted: mute ? 1 : 0, mute_days: days, mute_reason: reason,
        });
        toast(mute ? '已禁言（' + (days ? days + ' 天' : '永久') + '）' : '已解除禁言', 'ok');
        if (this.editUser && this.editUser.id === u.id && r.user) {
          this.editUser = { ...this.editUser, muted: r.user.muted,
                            muted_until: r.user.muted_until, muted_reason: r.user.muted_reason };
        }
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
    },

    // ------------------------------ 私信监控
    async loadPMs() {
      if (!this.can('pm.view')) return;
      this.pmLoading = true;
      try {
        let q = 'page=' + this.pmPage + '&size=30';
        const kw = (this.pmQ || '').trim();
        if (kw) q += '&q=' + encodeURIComponent(kw);
        if (this.pmUserId) q += '&user_id=' + this.pmUserId;
        const d = await Api.get('/admin/messages?' + q);
        this.pmItems = d.items || [];
        this.pmTotal = d.total || 0;
        this.pmPages = d.pages || 1;
      } catch (e) { toast(e.message, 'err'); }
      this.pmLoading = false;
    },
    onPMSearch() {
      clearTimeout(this.pmTimer);
      this.pmTimer = setTimeout(() => { this.pmPage = 1; this.pmUserId = 0; this.loadPMs(); }, 300);
    },
    pmFilterUser(uid) {
      // 点某人 = 只看与他相关的私信（发出的和收到的都算）
      this.pmUserId = (this.pmUserId === uid) ? 0 : uid;
      this.pmPage = 1;
      this.loadPMs();
    },
    pmGo(p) { this.pmPage = p; this.loadPMs(); },
    fmtPMRead(m) { return m.read_at ? '已读' : '未读'; },
    async delPM(m) {
      // 私信删了找不回来，确认里把双方和内容摘要都摆出来，避免点错行
      const who = (m.from.nickname || m.from.username) + ' → ' + (m.to.nickname || m.to.username);
      const brief = (m.content || '').slice(0, 60);
      if (!confirm('确定删除这条私信？删除后双方都看不到，且不可恢复。\n\n'
                   + who + '\n' + brief)) return;
      try {
        const d = await Api.post('/admin/messages/delete', { ids: [m.id] });
        toast('已删除 ' + (d.deleted || 0) + ' 条私信', 'ok');
        // 删掉最后一条时当前页会空，往后退一页
        if (this.pmItems.length <= 1 && this.pmPage > 1) this.pmPage--;
        await this.loadPMs();
      } catch (e) { toast(e.message, 'err'); }
    },

    // ------------------------------ 封禁 / 解封
    async setBanned(u, ban) {
      if (!u) return;
      const reason = ban ? (this.banReason || '').trim() : '';
      const days = ban ? Number(this.banDays || 0) : 0;
      const span = ban ? (days ? days + ' 天后自动解封' : '永久封禁') : '';
      if (ban && !confirm('确定封禁「' + (u.nickname || u.username) + '」？\n'
                          + '封禁后该账号只能浏览，不能提交或发言；名字会变棕并挂上「作弊者」标签。\n'
                          + span)) return;
      try {
        const r = await Api.put('/admin/users/' + u.id, {
          banned: ban ? 1 : 0, ban_reason: reason, ban_days: days,
        });
        toast(ban ? '已封禁（' + span + '）' : '已解封', 'ok');
        this.banReason = '';
        if (this.editUser && this.editUser.id === u.id && r.user) {
          // 用服务端返回的最终状态回填：标签、颜色都是后端算的，
          // 本地拼一份很容易和真相不一致（比如封禁自动加的「作弊者」）
          this.editUser = {
            ...this.editUser,
            banned: r.user.banned, ban_reason: r.user.ban_reason, ban_until: r.user.ban_until,
            tags: r.user.tags, tag: r.user.tag, color: r.user.color,
          };
          this.editOrigTags = JSON.stringify(r.user.tags);
        }
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
    },

    // ------------------------------ 标签（兼容旧的单头衔入口）
    async saveTag(u, tag) {
      try {
        await Api.put('/admin/users/' + u.id, { tag: tag || '' });
        u.tag = (tag || '').trim().slice(0, 12);
        toast('标签已更新', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    canEdit(field) {
      const u = this.editUser;
      if (!u || !u.manageable) return false;
      if (field === 'rename') return this.can('user.rename');
      if (field === 'password') return this.can('user.password');
      if (field === 'email') return this.can('user.email');
      if (field === 'role') return this.can('user.role') && !u.is_me && u.role !== 'owner';
      if (field === 'perm') return this.can('user.perm') && !u.is_me && u.role !== 'owner';
      if (field === 'tag') return this.can('user.tag') && u.tagEditable;
      return false;
    },
    roleOptions() {
      const allow = this.permCatalog.assignable_roles || [];
      return (this.permCatalog.roles || []).filter(r => allow.includes(r.key) || r.key === 'owner');
    },
    onRoleChange() {
      // 换了角色就等于换了默认模板，之前的增量没有意义，清掉避免出现互相矛盾的组合
      this.editUser.permsAdd = [];
      this.editUser.permsDel = [];
    },
    permBaseHas(key) {
      const tpl = (this.permCatalog.templates || {})[this.editUser.role] || [];
      return tpl.indexOf(key) >= 0;
    },
    permChecked(key) {
      const u = this.editUser;
      if (!u) return false;
      const base = this.permBaseHas(key);
      return base ? u.permsDel.indexOf(key) < 0 : u.permsAdd.indexOf(key) >= 0;
    },
    togglePerm(key, checked) {
      const u = this.editUser;
      const base = this.permBaseHas(key);
      const drop = a => { const i = a.indexOf(key); if (i >= 0) a.splice(i, 1); };
      if (checked) {
        drop(u.permsDel);
        if (!base && u.permsAdd.indexOf(key) < 0) u.permsAdd.push(key);
      } else {
        drop(u.permsAdd);
        if (base && u.permsDel.indexOf(key) < 0) u.permsDel.push(key);
      }
    },
    resetPerms() {
      this.editUser.permsAdd = [];
      this.editUser.permsDel = [];
    },
    /* 岗位预设：把一组权限直接铺到勾选表上。
       实现上仍然只是改 add/del 两个增量，不引入新概念——
       所以套完之后还能继续手改，保存的也还是增量。 */
    applyPreset(pr) {
      const u = this.editUser;
      if (!u) return;
      const tpl = (this.permCatalog.templates || {})[u.role] || [];
      const want = pr.perms || [];
      u.permsAdd = want.filter(k => tpl.indexOf(k) < 0);
      u.permsDel = tpl.filter(k => want.indexOf(k) < 0);
      toast('已套用「' + pr.name + '」预设，可继续微调', 'ok');
    },
    presetActive(pr) {
      const u = this.editUser;
      if (!u) return false;
      const tpl = (this.permCatalog.templates || {})[u.role] || [];
      const want = pr.perms || [];
      const add = want.filter(k => tpl.indexOf(k) < 0).sort().join();
      const del = tpl.filter(k => want.indexOf(k) < 0).sort().join();
      return add === u.permsAdd.slice().sort().join() && del === u.permsDel.slice().sort().join();
    },
    async saveUser() {
      const u = this.editUser, o = this.editOrig;
      if (!u || this.userSaving) return;
      const body = {};
      if (this.canEdit('rename')) {
        if ((u.username || '').trim() !== o.username) body.username = (u.username || '').trim();
        if ((u.nickname || '') !== (o.nickname || '')) body.nickname = u.nickname || '';
      }
      if (this.canEdit('tag')) {
        const now = JSON.stringify(u.tags || []);
        if (now !== this.editOrigTags) body.tags = u.tags || [];
        if ((u.name_color || '') !== (this.editOrigColor || '')) body.name_color = u.name_color || '';
      }
      if (this.canEdit('password') && this.pwReset) body.reset_password = this.pwReset;
      if (this.canEdit('email') && (u.email || '') !== (o.email || '')) body.email = u.email || '';
      if (this.canEdit('role') && u.role !== o.role) body.role = u.role;
      if (this.canEdit('perm')) {
        const add = u.permsAdd.slice().sort(), del = u.permsDel.slice().sort();
        if (add.join() !== (o.perms_add || []).join() || del.join() !== (o.perms_del || []).join()) {
          body.perms = { add, del };
        }
      }
      if (!Object.keys(body).length) return toast('没有改动');
      this.userSaving = true;
      try {
        const r = await Api.put('/admin/users/' + u.id, body);
        toast('已保存' + (r.changed && r.changed.length ? '：' + r.changed.join('、') : ''), 'ok');
        this.closeUser();
        await this.loadAll();
        // 改的是自己 → 权限可能变了，刷新一次登录态
        if (o.is_me) {
          const d = await Api.get('/auth/me').catch(() => null);
          if (d && d.user) store.user = d.user;
        }
      } catch (e) { toast(e.message, 'err'); }
      this.userSaving = false;
    },
    async loadTickets(page) {
      if (page) this.tkPage = page;
      try {
        let q = '?page=' + this.tkPage + '&size=20';
        if (this.tkStatus) q += '&status=' + encodeURIComponent(this.tkStatus);
        if (this.tkCat) q += '&category=' + encodeURIComponent(this.tkCat);
        const kw = (this.tkQ || '').trim();
        if (kw) q += '&q=' + encodeURIComponent(kw);
        const d = await Api.get('/tickets' + q);
        this.tickets = d.items;
        this.ticketCounts = d.counts || {};
        this.tkTotal = d.total;
        this.tkPages = d.pages;
      } catch (e) { /* 无 ticket.view 时忽略 */ }
      // 顺带取一次待审投稿数：后台进来就能看到「有几份等我批」，不用自己想起来去筛
      try {
        this.pendReviews = (await Api.get('/contribute/pending')).total || 0;
      } catch (e) { this.pendReviews = 0; }
    },
    /* 后台工单表里的「标记已回复」：就地改这一行，不整表重载，
       否则正在翻到第 3 页找问题的人会被弹回第 1 页。 */
    async markTicketReplied(t) {
      const prev = t.status;
      try {
        const d = await Api.put('/tickets/' + t.id, { status: 'replied' });
        t.status = d.status;
        t.status_name = d.status_name;
        t.replied = true;
        t.replied_at = d.replied_at;
        t.replied_by_name = d.replied_by_name;
        if (this.ticketCounts[prev] > 0) this.ticketCounts[prev] -= 1;
        this.ticketCounts.replied = (this.ticketCounts.replied || 0) + 1;
        toast('已标记为已回复', 'ok');
        if (this.tkStatus && this.tkStatus === prev) this.loadTickets();
      } catch (e) { toast(e.message, 'err'); }
    },
    /* 后台搜索也做防抖：管理员往往一边打字一边看结果 */
    onTkSearch() {
      clearTimeout(this.tkTimer);
      this.tkTimer = setTimeout(() => { this.tkPage = 1; this.loadTickets(); }, 300);
    },
    resetTkFilter() {
      this.tkQ = ''; this.tkStatus = ''; this.tkCat = '';
      this.tkPage = 1; this.loadTickets();
    },
    async loadRuntime() {
      try { this.runtime = await Api.get('/admin/runtime'); }
      catch (e) { toast(e.message, 'err'); }
    },
    uptimeText(s) {
      if (s == null) return '—';
      const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
      return (d ? d + ' 天 ' : '') + (d || h ? h + ' 小时 ' : '') + m + ' 分钟';
    },
    async stopServer() {
      if ((this.stopText || '').trim() !== 'STOP') {
        return toast('请输入大写的 STOP（区分大小写）再点停止', 'err');
      }
      if (!confirm('确定停止 YMOJ 服务？停止后本站所有人都会打不开，需要到服务器上重新执行 ./run.sh start。')) return;
      this.stopping = true;
      try {
        await Api.post('/admin/shutdown', { confirm: 'STOP' });
        this.dead = true;
      } catch (e) {
        toast(e.message, 'err');
        this.stopping = false;
      }
    },
    blankProblem() {
      return {
        id: null, code: '', title: '', difficulty: '普及-', tags: '', time_limit: 1000,
        memory_limit: 256, compare_mode: 'exact', partial: 0,
        spj_lang: 'python3', spj_code: '', visible: 1,
        description: '', input_format: '', output_format: '', hint: '',
        samples: [{ input: '', output: '' }], testcases: [{ input: '', output: '' }],
        has_data: false, data_cases: 0,
      };
    },
    async editProblem(p) {
      this.dataToken = '';           // 新题待保存时挂的数据包 token
      this.dataInfo = null;
      this.tcManual = false;
      if (p) {
        try {
          const full = await Api.get('/problems/' + p.id);
          // 没有「查看测试数据」权限时这个接口会 403，不能因此连题面都打不开
          const tc = this.can('testcase.view')
            ? await Api.get('/problems/' + p.id + '/testcases').catch(() => ({ items: [] }))
            : { items: [] };
          this.editing = {
            ...full, tags: (full.tags || []).join(','),
            samples: (full.samples || []).length ? full.samples : [{ input: '', output: '' }],
            testcases: tc.items.length ? tc.items : [{ input: '', output: '' }],
          };
          if (full.has_data) {
            this.dataInfo = { cases: full.data_cases, bytes: full.data_bytes };
          } else {
            this.tcManual = true;   // 没有数据包时，直接展开逐条录入
          }
        } catch (e) { toast(e.message, 'err'); }
      } else {
        this.editing = this.blankProblem();
      }
    },

    // ------------------------------ 测试数据包（zip）
    async uploadProblemData(ev) {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      if (!/\.zip$/i.test(file.name)) return toast('请选择 .zip 压缩包', 'err');
      this.dataUploading = true;
      try {
        if (this.editing.id) {
          // 已存在的题目：上传成功立即生效，不用等「保存」
          const d = await Api.upload('/problems/' + this.editing.id + '/data', file);
          this.dataInfo = { cases: d.cases, bytes: d.bytes };
          this.editing.has_data = true;
          toast('数据包已生效：' + d.cases + ' 组测试点', 'ok');
        } else {
          const d = await Api.upload('/uploads/testdata', file);
          this.dataToken = d.token;
          this.dataInfo = { cases: d.cases };
          toast('数据包已就绪，保存题目后生效：' + d.cases + ' 组测试点', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); }
      this.dataUploading = false;
    },
    downloadProblemData() {
      // 必须带 token：公网反向代理会把 Cookie 里的自定义项丢掉，光靠 cookie 会 401
      window.open(Api.fileUrl('/problems/' + this.editing.id + '/data'), '_blank');
    },
    async removeProblemData() {
      if (!confirm('确定删除这道题的数据包？判题将回落到下方逐条录入的测试点。')) return;
      try {
        await Api.del('/problems/' + this.editing.id + '/data');
        this.dataInfo = null;
        this.editing.has_data = false;
        toast('已删除数据包', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    async saveProblem() {
      this.saving = true;
      const e = this.editing;
      const editable = !e.id || this.can('problem.edit');
      const body = editable ? {
        code: e.code, title: e.title, difficulty: e.difficulty, tags: e.tags,
        description: e.description, input_format: e.input_format, output_format: e.output_format,
        hint: e.hint, samples: e.samples, time_limit: Number(e.time_limit),
        memory_limit: Number(e.memory_limit), compare_mode: e.compare_mode,
        partial: e.partial ? 1 : 0,
        spj_lang: e.compare_mode === 'spj' ? (e.spj_lang || 'python3') : '',
        spj_code: e.compare_mode === 'spj' ? (e.spj_code || '') : '',
      } : {};
      // 上下架单独一档权限：没有它就别把 visible 发上去，后端也会拦
      if (this.can('problem.publish')) body.visible = Number(e.visible);
      if (this.can('testcase.edit')) {
        body.testcases = e.testcases.filter(t => (t.input || '').length || (t.output || '').length);
        if (this.dataToken) body.data_token = this.dataToken;
      }
      try {
        if (e.id) await Api.put('/problems/' + e.id, body);
        else await Api.post('/problems', body);
        toast('已保存', 'ok');
        this.editing = null;
        await this.loadAll();
      } catch (err) { toast(err.message, 'err'); }
      this.saving = false;
    },
    async removeProblem(p) {
      if (!confirm('确定删除题目 ' + p.code + '？此操作不可恢复。')) return;
      try { await Api.del('/problems/' + p.id); toast('已删除', 'ok'); await this.loadAll(); }
      catch (e) { toast(e.message, 'err'); }
    },
    async toggleVisible(p) {
      try {
        await Api.put('/problems/' + p.id, { visible: p.visible ? 0 : 1 });
        toast(p.visible ? '已下架' : '已上架', 'ok');
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
    },
    async removeContest(c) {
      if (!confirm('确定删除比赛「' + c.title + '」？榜单会一起删除，不可恢复。')) return;
      try { await Api.del('/contests/' + c.id); toast('已删除', 'ok'); await this.loadAll(); }
      catch (e) { toast(e.message, 'err'); }
    },
    async removeAnnouncement(a) {
      if (!confirm('确定删除公告「' + a.title + '」？')) return;
      try { await Api.del('/announcements/' + a.id); toast('已删除', 'ok'); await this.loadAll(); }
      catch (e) { toast(e.message, 'err'); }
    },
    async postAnnouncement() {
      try {
        await Api.post('/announcements', this.newAnn);
        this.newAnn = { title: '', content: '' };
        toast('公告已发布', 'ok');
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
    },
    async createContest() {
      if (!this.newContest.title.trim()) return toast('请填写比赛标题', 'err');
      if (!this.picked.length) return toast('请至少选择一道题目', 'err');
      try {
        await Api.post('/contests', {
          title: this.newContest.title,
          description: this.newContest.description,
          start_at: Math.floor(new Date(this.newContest.start).getTime() / 1000),
          end_at: Math.floor(new Date(this.newContest.end).getTime() / 1000),
          rule: this.newContest.rule,
          problem_ids: this.picked.map(p => p.id),
        });
        toast('比赛已创建', 'ok');
        this.newContest = { title: '', description: '', start: '', end: '', rule: 'ACM', ids: [] };
        this.picked = [];
        await this.loadAll();
      } catch (e) { toast(e.message, 'err'); }
    },
    // ------------------------------ 比赛选题（搜索式选题器）
    async loadCP(reset) {
      if (reset) this.cp.page = 1;
      this.cp.busy = true;
      try {
        const qs = ['size=50', 'page=' + this.cp.page];
        const kw = (this.cp.q || '').trim();
        if (kw) qs.push('q=' + encodeURIComponent(kw));
        if (this.cp.diff) qs.push('difficulty=' + encodeURIComponent(this.cp.diff));
        if (this.cp.tag) qs.push('tag=' + encodeURIComponent(this.cp.tag));
        const d = await Api.get('/problems?' + qs.join('&'));
        this.cp.results = reset ? (d.items || []) : this.cp.results.concat(d.items || []);
        this.cp.total = d.total || 0;
        this.cp.loaded = true;
        // 标签分类的候选来自题库聚合（带数量），只在整页重置时刷新，翻页不清
        if (reset && d.tags) this.cpTags = d.tags;
      } catch (e) { toast(e.message, 'err'); }
      this.cp.busy = false;
    },
    clearCPFilter() {
      this.cp.q = '';
      this.cp.diff = '';
      this.cp.tag = '';
      this.loadCP(true);
    },
    onCPSearch() {
      clearTimeout(this._cpTimer);
      this._cpTimer = setTimeout(() => this.loadCP(true), 250);
    },
    async cpMore() { await this.loadCP(false); },
    isPicked(id) { return this.picked.some(x => x.id === id); },
    togglePicked(p) {
      const i = this.picked.findIndex(x => x.id === p.id);
      if (i >= 0) this.picked.splice(i, 1);
      else this.picked.push({ id: p.id, code: p.code, title: p.title, difficulty: p.difficulty, tags: p.tags || [] });
    },
    removePicked(i) { this.picked.splice(i, 1); },
    movePicked(i, dir) {
      const j = i + dir;
      if (j < 0 || j >= this.picked.length) return;
      const a = this.picked;
      [a[i], a[j]] = [a[j], a[i]];
    },
    addRow(list) { list.push({ input: '', output: '' }); },
    removeRow(list, i) { list.splice(i, 1); if (!list.length) list.push({ input: '', output: '' }); },
  },
  template: `
  <div>
    <template v-if="!embedded">
      <div class="page-head">
        <div><h1 class="page-title">管理后台</h1>
          <div class="page-sub">题目、测试数据、用户与比赛管理</div></div>
      </div>
      <div class="tabs mb-4" style="background:var(--bg-elev);border-radius:10px;border:1px solid var(--border)">
        <button v-for="t in visibleTabs" :key="t.key" class="tab" :class="{on: tab===t.key}"
                @click="tab=t.key">
          {{ t.label }}<span v-if="t.key==='tickets' && ticketCounts.open" class="tab-badge" style="background:var(--warn-soft);color:var(--warn)">{{ ticketCounts.open }}</span>
        </button>
      </div>
    </template>
    <div v-if="!visibleTabs.some(t => t.key === tab)" class="card card-pad">
      <div class="empty">当前账号没有这个页签的权限，请联系站长开通</div>
    </div>

    <!-- 题目 -->
    <div v-if="tab === 'problems'" class="card">
      <div class="card-head">
        <div class="card-title">
          全部题目（{{ apTotal }}）
          <span class="text-xs text-3" style="font-weight:500;margin-left:6px">
            已上架 {{ apPubTotal }}
          </span>
        </div>
        <div class="flex gap-2 items-center">
          <a v-if="can('problem.create')" class="btn btn-primary btn-sm"
             href="#/problem/new">+ 新建题目</a>
          <input class="input" style="width:180px" v-model="apQ" @input="apSearch"
                 placeholder="搜索编号 / 标题">
          <select class="select" style="width:130px" v-model="apDiff" @change="apFilter">
            <option value="">全部难度</option>
            <option v-for="d in meta.difficulties" :key="d" :value="d">{{ d }}</option>
          </select>
          <select class="select" style="width:110px" v-model="apPub" @change="apFilter">
            <option value="">全部状态</option>
            <option value="1">已上架</option>
            <option value="0">未上架</option>
          </select>
        </div>
      </div>
      <div class="table-wrap tall">
        <table class="tbl compact">
          <thead><tr><th>编号</th><th>标题</th><th>难度</th><th>可见性</th><th class="right">提交</th><th class="right">通过率</th><th class="right">操作</th></tr></thead>
          <tbody>
            <tr v-if="apLoading">
              <td colspan="7"><div class="empty">加载中…</div></td>
            </tr>
            <tr v-else-if="!problems.length">
              <td colspan="7"><div class="empty">没有符合条件的题目</div></td>
            </tr>
            <tr v-for="p in problems" :key="p.id">
              <td class="mono text-3">{{ p.code }}</td>
              <td><a :href="'#/problem/' + p.id">{{ p.title }}</a></td>
              <td><diff-tag :difficulty="p.difficulty"></diff-tag></td>
              <td>
                <span class="badge" :class="p.visible ? 'ac' : 'pending'">{{ p.visible ? '公开' : '隐藏' }}</span>
                <button v-if="can('problem.publish')" class="btn btn-sm"
                        style="margin-left:6px" @click="toggleVisible(p)">
                  {{ p.visible ? '下架' : '上架' }}
                </button>
              </td>
              <td class="right mono">{{ p.total_submissions }}</td>
              <td class="right mono">{{ p.pass_rate }}%</td>
              <td class="right">
                <a class="btn btn-sm" :href="'#/problem/' + p.id + '/edit'">{{ can('problem.edit') ? '编辑' : '查看' }}</a>
                <button v-if="can('problem.delete')" class="btn btn-sm btn-danger" style="margin-left:6px" @click="removeProblem(p)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <pager :page="apPage" :pages="apPages" :total="apTotal" :size="50" jump
             @go="apGo"></pager>
    </div>

    <!-- 成员 -->
    <div v-else-if="tab === 'users'" class="grid gap-4" style="align-items:start">
      <div class="card">
        <div class="card-head">
          <div class="card-title">成员（{{ upTotal }}）</div>
          <div class="flex gap-2 items-center">
            <button v-if="can('user.create')" class="btn btn-sm btn-primary"
                    @click="openCreateUser">+ 新建成员</button>
            <input class="input" style="width:200px" v-model="uq" @input="upSearch"
                   placeholder="搜索用户名 / 昵称 / 邮箱 / ID">
            <select class="select" style="width:110px" v-model="uRole" @change="upFilter">
              <option value="">全部角色</option>
              <option v-for="r in permCatalog.roles" :key="r.key" :value="r.key">{{ r.name }}</option>
            </select>
          </div>
        </div>
        <div class="table-wrap tall">
          <table class="tbl compact">
            <thead><tr><th>ID</th><th>成员</th><th>邮箱</th><th>角色</th><th class="right">权限</th><th class="right">提交</th><th class="right">注册</th><th class="right">操作</th></tr></thead>
            <tbody>
              <tr v-if="upLoading">
                <td colspan="8"><div class="empty">加载中…</div></td>
              </tr>
              <tr v-else-if="!users.length">
                <td colspan="8"><div class="empty">没有符合条件的成员</div></td>
              </tr>
              <tr v-for="u in users" :key="u.id">
                <td class="mono text-3">{{ u.id }}</td>
                <td>
                  <div class="flex items-center gap-2">
                    <avatar :name="u.nickname || u.username" size="sm" :src="(u || {}).avatar"></avatar>
                  <div style="line-height:1.35">
                    <div style="font-weight:600">
                      <uname :u="u"></uname>
                      <span v-if="u.is_me" class="text-xs text-3">（我）</span>
                      <span v-if="u.banned" class="ban-flag">已封禁</span>
                      <span v-if="u.muted" class="mute-flag" title="被禁言：不能发私信 / 发帖 / 发题解">已禁言</span>
                      <span v-if="u.avatar_locked" class="lock-flag" title="该成员的头像功能已被停用">头像停用</span>
                    </div>
                    <div class="mono text-xs text-3">{{ u.username }}</div>
                  </div>
                  </div>
                </td>
                <td class="text-2 text-sm">{{ u.email || '—' }}</td>
                <td><span class="role-tag" :class="'rt-' + u.role">{{ u.role_name }}</span></td>
                <td class="right">
                  <span class="mono text-sm">{{ u.perms.length }}</span>
                  <span v-if="u.customized" class="perm-dot" title="已单独增删权限"></span>
                </td>
                <td class="right mono">{{ u.subs }}</td>
                <td class="right text-xs text-3">{{ fmtTime(u.created_at).slice(0,10) }}</td>
                <td class="right">
                  <button class="btn btn-sm" @click="openUser(u)">
                    {{ u.manageable ? '管理' : '查看' }}
                  </button>
                  <!-- 一键封禁头像功能：不进口弹窗，列表里点一下就生效 -->
                  <button v-if="can('user.ban') && u.manageable && !u.is_me"
                          class="btn btn-sm avatar-lock-btn" :class="{ on: u.avatar_locked }"
                          style="margin-left:6px"
                          :title="u.avatar_locked ? '恢复该成员的头像功能' : '停用该成员的头像功能，并清除已上传的头像'"
                          @click="setAvatarLock(u, !u.avatar_locked)">
                    {{ u.avatar_locked ? '恢复头像' : '停用头像' }}
                  </button>
                  <!-- 一键禁言：能登录能做题，不能发私信 / 发帖 / 发题解 -->
                  <button v-if="can('user.mute') && u.manageable && !u.is_me && !u.banned"
                          class="btn btn-sm mute-btn" :class="{ on: u.muted }"
                          style="margin-left:6px"
                          :title="u.muted
                            ? '解除禁言：恢复私信 / 发帖 / 题解'
                            : '禁言该成员（可设时长），期间不能发私信、发帖、回帖、发题解'"
                          @click="setMuted(u, !u.muted)">
                    {{ u.muted ? '解除禁言' : '禁言' }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <pager :page="upPage" :pages="upPages" :total="upTotal" :size="50" jump
               @go="upGo"></pager>
      </div>

      <!-- 操作留痕 -->
      <div class="card" v-if="audit.length">
        <div class="card-head">
          <div class="card-title">最近操作记录</div>
          <span class="text-xs text-3">改名、改角色、重置密码、调整权限都会留痕</span>
        </div>
        <div style="max-height:260px;overflow:auto">
          <div v-for="a in audit" :key="a.id" class="audit-row">
            <span class="audit-action" :class="'aa-' + a.action">{{ a.action }}</span>
            <span class="audit-text">{{ auditText(a) }}</span>
            <span class="text-xs text-3">{{ timeAgo(a.created_at) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 私信监控 -->
    <div v-else-if="tab === 'pms'" class="card">
      <div class="card-head" style="flex-wrap:wrap;gap:10px">
        <div>
          <div class="card-title">私信监控 <span class="tab-badge">{{ pmTotal }}</span></div>
          <span class="text-xs text-3">所有成员之间的私信往来；点发件人 / 收件人可只看与某人相关的消息</span>
        </div>
        <div class="flex gap-2 items-center">
          <input class="input" style="width:220px" v-model="pmQ" @input="onPMSearch"
                 @keyup.enter="onPMSearch" placeholder="搜内容 / 用户名 / 昵称">
          <button v-if="pmUserId" class="btn btn-sm" @click="pmFilterUser(pmUserId)">
            取消按人筛选</button>
        </div>
      </div>
      <div v-if="pmLoading" style="padding:20px"><loading></loading></div>
      <div v-else-if="!pmItems.length" class="empty">
        <div class="empty-icon">📭</div>
        {{ pmUserId || (pmQ || '').trim() ? '没有匹配的私信' : '站内还没有私信记录' }}
      </div>
      <div v-else>
        <div v-for="m in pmItems" :key="m.id" class="pm-row">
          <div class="pm-head">
            <button class="pm-party" :class="{ on: pmUserId === m.from.id }"
                    :title="'只看与 ' + m.from.nickname + ' 相关的私信'"
                    @click="pmFilterUser(m.from.id)">
              <avatar :name="m.from.nickname" size="sm" :src="m.from.avatar"></avatar>
              <uname :u="m.from"></uname>
            </button>
            <span class="pm-arrow" title="发私信">→</span>
            <button class="pm-party" :class="{ on: pmUserId === m.to.id }"
                    :title="'只看与 ' + m.to.nickname + ' 相关的私信'"
                    @click="pmFilterUser(m.to.id)">
              <avatar :name="m.to.nickname" size="sm" :src="m.to.avatar"></avatar>
              <uname :u="m.to"></uname>
            </button>
            <span class="text-xs text-3 mono">#{{ m.id }}</span>
            <span class="pm-read" :class="m.read_at ? 'read' : 'unread'">{{ fmtPMRead(m) }}</span>
            <span class="text-xs text-3" style="margin-left:auto">{{ fmtTime(m.created_at) }}</span>
            <button v-if="can('pm.manage')" class="btn btn-sm btn-ghost" title="删除这条私信"
                    style="color:var(--danger,#d33)" @click="delPM(m)">删除</button>
          </div>
          <div class="pm-content">{{ m.content }}</div>
        </div>
        <pager :page="pmPage" :pages="pmPages" @go="pmGo"></pager>
      </div>
    </div>

    <!-- 比赛 -->
    <div v-else-if="tab === 'contests'" class="grid gap-4" style="align-items:start"
         :style="{ gridTemplateColumns: can('contest.create') ? '340px minmax(0,1fr)' : 'minmax(0,1fr)' }">
      <div v-if="can('contest.create')" class="card card-pad">
        <div class="flex-between mb-3">
          <div class="card-title">快捷新建</div>
          <a class="btn btn-sm btn-primary" href="#/contest/new">全页编辑器 →</a>
        </div>
        <div class="field"><label class="label">标题</label><input class="input" v-model="newContest.title"></div>
        <div class="field"><label class="label">描述</label><textarea class="textarea" rows="2" v-model="newContest.description"></textarea></div>
        <div class="field"><label class="label">开始时间</label><input class="input" type="datetime-local" v-model="newContest.start"></div>
        <div class="field"><label class="label">结束时间</label><input class="input" type="datetime-local" v-model="newContest.end"></div>
        <div class="field"><label class="label">赛制</label>
          <select class="select" v-model="newContest.rule"><option value="ACM">ACM</option><option value="OI">OI</option></select>
        </div>
        <div class="field"><label class="label">选择题目</label>
          <div class="cp-picker">
            <div class="flex gap-2 mb-2 items-center">
              <div class="tk-search" style="flex:1">
                <input class="input" v-model="cp.q" @input="onCPSearch" @keyup.enter="onCPSearch"
                       placeholder="搜索题号 / 题目名…">
                <button v-if="cp.q" class="tk-search-clear" title="清空"
                        @click="cp.q=''; loadCP(true)">×</button>
              </div>
              <select class="select" style="width:130px;flex:none" v-model="cp.diff" @change="loadCP(true)">
                <option value="">全部难度</option>
                <option v-for="d in diffOrder()" :key="d" :value="d">{{ d }}</option>
              </select>
              <select class="select" style="width:150px;flex:none" v-model="cp.tag" @change="loadCP(true)"
                      title="按题目标签分类筛选">
                <option value="">全部分类</option>
                <option v-for="t in cpTags.slice(0, 60)" :key="t.name" :value="t.name">
                  {{ t.name }}（{{ t.count }}）
                </option>
              </select>
              <button v-if="cp.q || cp.diff || cp.tag" class="btn btn-sm" style="flex:none"
                      @click="clearCPFilter" title="清空全部筛选">清空</button>
            </div>
            <div class="cp-results">
              <div v-if="cp.busy && !cp.results.length" class="cp-empty">搜索中…</div>
              <div v-else-if="!cp.results.length" class="cp-empty">
                {{ (cp.q || cp.diff || cp.tag) ? '没有匹配的题目' : '题库为空' }}
              </div>
              <label v-for="p in cp.results" :key="p.id" class="cp-row" :class="{on: isPicked(p.id)}">
                <input type="checkbox" :checked="isPicked(p.id)" @change="togglePicked(p)">
                <span class="mono cp-code">{{ p.code }}</span>
                <span class="cp-title">{{ p.title }}</span>
                <span class="cp-tags" v-if="p.tags && p.tags.length">
                  <span v-for="t in p.tags.slice(0, 3)" :key="t" class="tag cp-tag">{{ t }}</span>
                  <span v-if="p.tags.length > 3" class="cp-tag-more">+{{ p.tags.length - 3 }}</span>
                </span>
                <diff-tag :difficulty="p.difficulty"></diff-tag>
                <span v-if="!p.visible" class="cp-hidden" title="普通成员看不到这道题">隐藏</span>
              </label>
            </div>
            <div class="cp-foot">
              <span class="text-xs text-3">
                共 {{ cp.total }} 题<template v-if="cp.q">匹配「{{ cp.q }}」</template>
              </span>
              <button v-if="cp.results.length < cp.total" class="btn btn-sm"
                      :disabled="cp.busy" @click="cpMore">
                {{ cp.busy ? '加载中…' : '加载更多' }}
              </button>
            </div>
            <div v-if="picked.length" class="cp-picked">
              <div class="cp-picked-head">
                已选 <b>{{ picked.length }}</b> 题（自上而下即比赛中 A、B、C… 的顺序）
              </div>
              <div v-for="(p, i) in picked" :key="p.id" class="cp-pick-row">
                <span class="mono cp-code">{{ p.code }}</span>
                <span class="cp-title">{{ p.title }}</span>
                <span class="cp-tags" v-if="p.tags && p.tags.length">
                  <span v-for="t in p.tags.slice(0, 2)" :key="t" class="tag cp-tag">{{ t }}</span>
                </span>
                <diff-tag :difficulty="p.difficulty"></diff-tag>
                <span class="flex gap-1" style="margin-left:auto;flex:none">
                  <button class="btn btn-sm cp-move" :disabled="i === 0"
                          @click="movePicked(i, -1)" title="上移">↑</button>
                  <button class="btn btn-sm cp-move" :disabled="i === picked.length - 1"
                          @click="movePicked(i, 1)" title="下移">↓</button>
                  <button class="btn btn-sm btn-danger" @click="removePicked(i)" title="移除">×</button>
                </span>
              </div>
            </div>
          </div>
        </div>
        <button class="btn btn-primary btn-block" @click="createContest">创建比赛</button>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">已创建比赛</div></div>
        <div v-for="c in contests" :key="c.id" class="list-row">
          <div style="flex:1">
            <a :href="'#/contest/' + c.id" style="font-weight:600">{{ c.title }}</a>
            <div class="text-xs text-3">{{ fmtTime(c.start_at) }} — {{ fmtTime(c.end_at) }} · {{ contestRuleName(c.rule) }}</div>
          </div>
          <span class="contest-status" :class="'cs-' + c.status">{{ c.status }}</span>
          <a v-if="can('contest.create')" class="btn btn-sm" style="margin-left:8px"
             :href="'#/contest/' + c.id + '/edit'">编辑</a>
          <button v-if="can('contest.delete')" class="btn btn-sm btn-danger"
                  style="margin-left:8px" @click="removeContest(c)">删除</button>
        </div>
      </div>
    </div>

    <!-- 工单 -->
    <div v-else-if="tab === 'tickets'" class="card">
      <div v-if="pendReviews" class="notice mb-0"
           style="margin:14px 16px 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <b>有 {{ pendReviews }} 份题目投稿待审核</b>
        <span class="text-xs text-3">通过后自动建题入库</span>
        <div class="flex gap-2" style="margin-left:auto">
          <a class="btn btn-sm" href="#/contribute">去投稿中心处理</a>
          <button class="btn btn-sm btn-primary"
                  @click="tkCat = 'problem'; tkStatus = 'open'; tkQ = ''; tkPage = 1; loadTickets()">按类型筛选</button>
        </div>
      </div>
      <div class="card-head">
        <div class="card-title">
          工单（{{ tkTotal }}）
          <span class="text-xs text-3" style="font-weight:400;margin-left:6px">
            待处理 {{ ticketCounts.open || 0 }} · 已回复 {{ ticketCounts.replied || 0 }} · 处理中 {{ ticketCounts.processing || 0 }} · 已关闭 {{ ticketCounts.closed || 0 }}
          </span>
        </div>
        <div class="flex gap-2 items-center">
          <select class="select" style="width:112px" v-model="tkCat" @change="tkPage = 1; loadTickets()">
            <option value="">全部类型</option>
            <option v-for="c in (meta.ticket_categories || [])" :key="c.key" :value="c.key">{{ c.name }}</option>
          </select>
          <select class="select" style="width:104px" v-model="tkStatus" @change="tkPage = 1; loadTickets()">
            <option value="">全部状态</option>
            <option v-for="s in (meta.ticket_status || [])" :key="s.key" :value="s.key">{{ s.name }}</option>
          </select>
          <div class="tk-search" style="width:220px;max-width:38%">
            <input class="input" v-model="tkQ" @input="onTkSearch" @keyup.enter="onTkSearch"
                   placeholder="搜标题 / 内容 / 回复 / 提交人 / #编号">
            <button v-if="tkQ" class="tk-search-clear" @click="tkQ = ''; tkPage = 1; loadTickets()" title="清空">×</button>
          </div>
        </div>
      </div>
      <div v-if="tkQ || tkCat || tkStatus" class="tk-result-bar" style="margin:0 16px 10px">
        <span>筛选后 <b>{{ tkTotal }}</b> 条<template v-if="tkQ">，匹配「{{ tkQ }}」</template></span>
        <button class="link-btn" @click="resetTkFilter">清空筛选</button>
      </div>
      <div class="table-wrap">
        <table class="tbl compact">
          <thead><tr><th style="width:96px">状态</th><th>标题</th><th style="width:110px">类型</th><th style="width:120px">提交人</th><th class="right" style="width:60px">回复</th><th class="right" style="width:110px">更新时间</th><th class="right" style="width:104px">处理</th></tr></thead>
          <tbody>
            <tr v-for="t in tickets" :key="t.id">
              <td>
                <span class="tk-status" :class="'tk-' + t.status">{{ t.status_name }}</span>
                <div class="mono text-3" style="font-size:11px;margin-top:2px">#{{ t.id }}</div>
              </td>
              <td>
                <a :href="'#/ticket/' + t.id">{{ t.title }}</a>
                <span v-if="t.private" class="tk-private" style="margin-left:6px">非公开</span>
              </td>
              <td class="text-3 text-sm">{{ t.category_name }}</td>
              <td class="text-2">{{ t.nickname || t.username }}</td>
              <td class="right mono">{{ t.replies }}</td>
              <td class="right text-xs text-3">{{ timeAgo(t.updated_at) }}</td>
              <td class="right">
                <button v-if="t.status === 'open' || t.status === 'processing'"
                        class="btn btn-sm tk-mark-btn" @click="markTicketReplied(t)">标记已回复</button>
                <span v-else-if="t.replied" class="text-xs text-3"
                      :title="'由 ' + (t.replied_by_name || '管理员') + ' 标记'">{{ t.replied_by_name || '管理员' }}</span>
                <span v-else class="text-xs text-3">—</span>
              </td>
            </tr>
            <tr v-if="!tickets.length">
              <td colspan="7"><div class="empty">{{ tkQ || tkCat || tkStatus ? '没有匹配的工单' : '暂无工单' }}</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <pager :page="tkPage" :pages="tkPages" @go="loadTickets"></pager>
    </div>

    <!-- 系统 -->
    <div v-else-if="tab === 'system'" class="grid gap-4">
    <div class="grid gap-4" style="align-items:start"
         :style="{ gridTemplateColumns: can('system.shutdown') ? 'minmax(0,1fr) 340px' : 'minmax(0,1fr)' }">
      <div class="card">
        <div class="card-head">
          <div class="card-title">运行状态</div>
          <button class="btn btn-sm" @click="loadRuntime">刷新</button>
        </div>
        <div v-if="runtime" class="card-pad">
          <div class="rt-grid">
            <div class="rt-cell"><span>监听地址</span><b class="mono">{{ runtime.host }}:{{ runtime.port }}</b></div>
            <div class="rt-cell"><span>进程 PID</span><b class="mono">{{ runtime.pid }}</b></div>
            <div class="rt-cell"><span>已运行</span><b>{{ uptimeText(runtime.uptime) }}</b></div>
            <div class="rt-cell"><span>内存占用</span><b class="mono">{{ runtime.rss_mb }} MB</b></div>
            <div class="rt-cell"><span>累计 CPU</span><b class="mono">{{ runtime.cpu_percent }}%</b></div>
            <div class="rt-cell"><span>线程数</span><b class="mono">{{ runtime.threads }}</b></div>
            <div class="rt-cell"><span>系统负载</span><b class="mono" style="font-size:13px">{{ (runtime.loadavg || []).map(v => v.toFixed(1)).join(' / ') }}</b></div>
            <div class="rt-cell"><span>判题队列</span><b class="mono">{{ runtime.pending_judge }} 个</b></div>
            <div class="rt-cell"><span>数据库</span><b class="mono">{{ runtime.db_size_mb }} MB</b></div>
            <div class="rt-cell"><span>Python</span><b class="mono">{{ runtime.python }}</b></div>
          </div>
          <div class="side-hint" style="margin-top:14px">
            空闲时进程基本不占 CPU（阻塞在等待连接上），只有编译 / 判题的那几百毫秒会跑满一个核；
            内存常驻约 {{ runtime.rss_mb }} MB。关掉浏览器不会停服务，想彻底退出请用右侧的停止按钮。
          </div>
        </div>
        <div v-else class="empty">点击右上角「刷新」读取运行状态</div>
      </div>

      <div class="card card-pad" v-if="can('system.shutdown')">
        <div class="card-title mb-2" style="color:var(--err)">危险操作</div>
        <p class="text-sm text-2" style="line-height:1.7">
          停止后本机与服务上的所有访客都会立刻打不开，需要到运行目录重新执行
          <code class="mono">./run.sh start</code> 才能恢复。
          只有管理员账号能使用，且必须手动输入大写的 <b>STOP</b>（区分大小写）确认。
        </p>
        <div class="field mt-3">
          <label class="label">输入 STOP 确认（必须大写）</label>
          <input class="input mono" v-model="stopText" placeholder="STOP" :disabled="stopping">
        </div>
        <button class="btn btn-danger btn-block" :disabled="stopping" @click="stopServer">
          {{ stopping ? '正在停止…' : '停止 OJ 服务' }}
        </button>
        <div v-if="!runtime || !runtime.can_shutdown" class="side-hint" style="margin-top:10px">
          当前实例不支持远程停止（可能是前台调试启动的），请用 Ctrl+C 或 run.sh stop。
        </div>
      </div>
    </div>

    <!-- 注册与邮件 -->
    <div class="card" v-if="can('system.config') && mail">
      <div class="card-head">
        <div class="card-title">注册与邮件</div>
        <div class="flex gap-2 items-center">
          <span class="tk-status" :class="mail.ready ? 'tk-closed' : 'tk-open'">
            {{ mail.ready ? '发信正常' : '未配置发信邮箱' }}
          </span>
          <button class="btn btn-sm" @click="loadSettings">刷新</button>
        </div>
      </div>
      <div class="card-pad">
        <div v-if="!mail.ready" class="notice notice-warn mb-3">
          还没配发信邮箱，所以注册<b>不要求</b>邮箱验证码（只填邮箱、过图形验证码）。
          填好下面的 SMTP 信息并保存，注册就会自动切换成「必须收验证码」。
        </div>
        <div v-else class="hint mb-3">
          当前发件人 <b class="mono">{{ mail.from }}</b>，注册必须通过邮箱验证码。
          QQ / 163 邮箱要填「授权码」而不是登录密码。
        </div>

        <div class="flex gap-2 items-center mb-3" style="flex-wrap:wrap">
          <span class="text-xs text-3" style="min-width:64px">快捷填充</span>
          <button class="btn btn-sm" @click="applyMailPreset('qq')">QQ 邮箱</button>
          <button class="btn btn-sm" @click="applyMailPreset('qq-ex')">腾讯企业邮</button>
          <button class="btn btn-sm" @click="applyMailPreset('163')">163 邮箱</button>
          <button class="btn btn-sm" @click="applyMailPreset('gmail')">Gmail</button>
          <button class="btn btn-sm" @click="applyMailPreset('outlook')">Outlook</button>
          <button class="btn btn-sm" @click="applyMailPreset('resend')">Resend</button>
          <button class="btn btn-sm" @click="applyMailPreset('sendgrid')">SendGrid</button>
        </div>

        <div class="grid grid-3 gap-3">
          <div class="field"><label class="label">SMTP 服务器</label>
            <input class="input mono" v-model="mailForm['mail.host']" placeholder="smtp.qq.com"></div>
          <div class="field"><label class="label">端口</label>
            <input class="input mono" v-model="mailForm['mail.port']" placeholder="587"></div>
          <div class="field"><label class="label">加密方式</label>
            <select class="select" v-model="mailForm['mail.tls']">
              <option value="starttls">STARTTLS（587）</option>
              <option value="ssl">SSL（465）</option>
              <option value="none">不加密（25，仅内网）</option>
            </select>
          </div>
        </div>
        <div class="grid grid-2 gap-3">
          <div class="field"><label class="label">发信账号</label>
            <input class="input mono" v-model="mailForm['mail.user']" placeholder="通常是完整邮箱地址"></div>
          <div class="field"><label class="label">授权码 / 密码</label>
            <input class="input mono" type="password" v-model="mailForm['mail.pass']"
                   :placeholder="mail.pass_set ? '已设置，留空表示不修改' : '未设置'"></div>
        </div>
        <div class="grid grid-2 gap-3">
          <div class="field"><label class="label">发件人地址</label>
            <input class="input mono" v-model="mailForm['mail.from']" placeholder="noreply@your-domain.com"></div>
          <div class="field"><label class="label">发件人名称</label>
            <input class="input" v-model="mailForm['mail.from_name']" placeholder="YMOJ 在线评测"></div>
        </div>

        <div class="sec-title">注册规则</div>
        <div class="grid grid-4 gap-3">
          <label class="check-row"><input type="checkbox"
                 :checked="mailForm['reg.need_email'] === '1'"
                 @change="mailForm['reg.need_email'] = $event.target.checked ? '1' : '0'">
            <span>注册必须填邮箱</span></label>
          <label class="check-row"><input type="checkbox"
                 :checked="mailForm['reg.need_code'] === '1'"
                 @change="mailForm['reg.need_code'] = $event.target.checked ? '1' : '0'">
            <span>必须通过邮箱验证码</span></label>
          <label class="check-row"><input type="checkbox"
                 :checked="mailForm['reg.captcha'] === '1'"
                 @change="mailForm['reg.captcha'] = $event.target.checked ? '1' : '0'">
            <span>注册需要图形验证码</span></label>
          <label class="check-row"><input type="checkbox"
                 :checked="mailForm['reg.block_temp_mail'] === '1'"
                 @change="mailForm['reg.block_temp_mail'] = $event.target.checked ? '1' : '0'">
            <span>拒绝一次性邮箱</span></label>
        </div>

        <div class="sec-title">防刷阈值</div>
        <div class="grid grid-4 gap-3">
          <div class="field"><label class="label">提交间隔（秒）</label>
            <input class="input mono" type="number" v-model="mailForm['guard.submit_interval']"></div>
          <div class="field"><label class="label">每人每小时提交</label>
            <input class="input mono" type="number" v-model="mailForm['guard.submit_hourly']"></div>
          <div class="field"><label class="label">每人同时排队</label>
            <input class="input mono" type="number" v-model="mailForm['guard.submit_pending']"></div>
          <div class="field"><label class="label">全站队列上限</label>
            <input class="input mono" type="number" v-model="mailForm['guard.queue_max']"></div>
        </div>
        <div class="grid grid-3 gap-3">
          <div class="field"><label class="label">同一 IP 每小时提交</label>
            <input class="input mono" type="number" v-model="mailForm['guard.ip_hourly']"></div>
          <div class="field"><label class="label">新号 10 分钟内每小时上限</label>
            <input class="input mono" type="number" v-model="mailForm['guard.newuser_hourly']"></div>
          <div class="field"><label class="label">新号静默期（秒）</label>
            <input class="input mono" type="number" v-model="mailForm['guard.newuser_wait']"></div>
        </div>
        <div class="hint-text">
          静默期 = 注册后多少秒内不许提交代码。填 0 关闭；想挡脚本填 60 就够，
          正常人注册完看题意的时间比这长。
        </div>

        <div class="sec-title">功能开关</div>
        <div class="grid grid-3 gap-3">
          <label class="check-row"><input type="checkbox"
                 :checked="mailForm['avatar.enabled'] === '1'"
                 @change="mailForm['avatar.enabled'] = $event.target.checked ? '1' : '0'">
            <span>允许成员上传头像</span></label>
          <label class="check-row"><input type="checkbox"
                 :checked="mailForm['pm.enabled'] === '1'"
                 @change="mailForm['pm.enabled'] = $event.target.checked ? '1' : '0'">
            <span>允许站内私信</span></label>
        </div>
        <div class="hint-text">关闭后入口立刻隐藏、接口同步拒绝；个别成员闹事时也可以只在成员弹窗里停用一个人的头像。</div>

        <div class="sec-title">发信体检</div>
        <div class="flex gap-2 items-center" style="flex-wrap:wrap">
          <button class="btn" @click="diagMail" :disabled="diagBusy">
            {{ diagBusy ? '体检中…' : '检测连通性' }}
          </button>
          <span class="text-xs text-3">用上面填的值实时检测（不写库）。收不到信时先点这里，
            能分清是网络出不去、加密方式不对，还是授权码错了。</span>
        </div>
        <div v-if="diagRes" class="diag-box mt-3">
          <div class="diag-head" :class="diagRes.ok ? 'is-ok' : 'is-bad'">
            {{ diagRes.ok ? '全链路通过：保存后即可发信' : '卡住了，按下面提示改' }}
          </div>
          <div v-for="s in diagRes.steps" :key="s.step" class="diag-row">
            <span class="diag-dot" :class="s.ok ? 'is-ok' : 'is-bad'">{{ s.ok ? '✓' : '✗' }}</span>
            <span class="diag-step">{{ stepName(s.step) }}</span>
            <span class="diag-detail">{{ s.detail }}<em v-if="s.ms !== undefined"> · {{ s.ms }} ms</em></span>
          </div>
        </div>

        <div class="flex gap-2 mt-3 items-center">
          <button class="btn btn-primary" @click="saveSettings" :disabled="mailBusy">
            {{ mailBusy ? '保存中…' : '保存设置' }}
          </button>
          <input class="input" style="max-width:240px" v-model="testTo" placeholder="测试收件邮箱">
          <button class="btn" @click="testMail" :disabled="testBusy">
            {{ testBusy ? '发送中…' : '发一封测试邮件' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 数据导入 -->
    <div class="card" v-if="can('system.config')">
      <div class="card-head">
        <div class="card-title">数据导入</div>
        <span class="text-xs text-3">把另一份 YMOJ 库里的成员与题目搬过来</span>
      </div>
      <div class="card-pad">
        <p class="text-sm text-2" style="line-height:1.75;margin-top:0">
          线上的数据目录是持久化的，<b>换代码不会换库</b>，所以在本地攒下的成员、题目、
          提交记录不会自动跟上来。选一个 <code class="mono">oj.db</code> 上传，
          服务端按<b>用户名 / 题号</b>去重合并，<b>只增不删</b>：
          线上已有的记录一条都不会被覆盖，导出库里有而线上没有的才补进来。
        </p>
        <div class="flex gap-2 items-center mt-3" style="flex-wrap:wrap">
          <input ref="importFile" type="file" accept=".db,.sqlite,.sqlite3,.db3"
                 class="input" style="max-width:270px;padding:6px 8px">
          <button class="btn" :disabled="importBusy" @click="doImport(true)">预演（不写库）</button>
          <button class="btn btn-primary" :disabled="importBusy" @click="doImport(false)">
            {{ importBusy ? '处理中…' : '开始导入' }}
          </button>
        </div>
        <div v-if="importRes" class="mt-3">
          <div class="text-sm">
            源库：{{ importRes.source.users }} 位成员、{{ importRes.source.problems }} 道题；
            本次{{ importRes.dry_run ? '将' : '已' }}新增 <b>{{ importRes.added }}</b> 行
            <span v-if="importRes.dry_run" class="text-3">（预演结果，还没写库）</span>
          </div>
          <div class="flex gap-2 mt-2" style="flex-wrap:wrap">
            <span v-for="(v, k) in importRes.tables" :key="k" v-show="v.added"
                  class="cat-tag cat-general">{{ k }} +{{ v.added }}</span>
          </div>
          <div v-if="(importRes.errors || []).length" class="notice notice-warn mt-3">
            有条目被跳过：{{ importRes.errors.join('；') }}
          </div>
        </div>
        <div class="side-hint" style="margin-top:10px">
          不导入站点设置、验证码与限流计数——那些是本机运行状态，搬过来只会让人莫名被限流。
          导入的成员保留原密码，可以直接用原来的密码登录。
        </div>
      </div>
    </div>

    <!-- 数据库备份 -->
    <div class="card" v-if="can('system.config')">
      <div class="card-head">
        <div class="card-title">数据库备份</div>
        <div class="flex gap-2 items-center">
          <button class="btn btn-sm" @click="loadBackups">刷新</button>
          <button class="btn btn-sm btn-primary" :disabled="backupBusy" @click="backupNow">
            {{ backupBusy ? '备份中…' : '立即备份' }}
          </button>
        </div>
      </div>
      <div class="card-pad" style="padding-top:0">
        <div class="table-wrap">
          <table class="tbl compact">
            <thead>
              <tr><th>备份文件</th><th class="right" style="width:96px">大小</th>
                  <th class="right" style="width:130px">时间</th>
                  <th class="right" style="width:78px">操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="b in backups" :key="b.name">
                <td class="mono text-sm">{{ b.name }}</td>
                <td class="right mono text-2">{{ sizeText(b.bytes) }}</td>
                <td class="right text-xs text-3">{{ timeAgo(b.created_at) }}</td>
                <td class="right"><button class="btn btn-sm" @click="downloadBackup(b)">下载</button></td>
              </tr>
              <tr v-if="!backups.length">
                <td colspan="4"><div class="empty">还没有备份，点「立即备份」生成第一份</div></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="side-hint" style="margin-top:10px">
          服务每次启动会自动存一份（保留最近 12 份）。<b>发布新版本前先点一次「立即备份」</b>：
          万一发布包装进了旧的 data/ 目录，这份备份就是能把数据救回来的东西。
        </div>
      </div>
    </div>
    </div>

    <!-- 公告 -->
    <div v-else class="grid gap-4" style="align-items:start"
         :style="{ gridTemplateColumns: can('announcement.create') ? '340px minmax(0,1fr)' : 'minmax(0,1fr)' }">
      <div v-if="can('announcement.create')" class="card card-pad">
        <div class="card-title mb-3">发布公告</div>
        <div class="field"><label class="label">标题</label><input class="input" v-model="newAnn.title"></div>
        <div class="field"><label class="label">内容</label><textarea class="textarea" rows="5" v-model="newAnn.content"></textarea></div>
        <button class="btn btn-primary btn-block" @click="postAnnouncement">发布</button>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">历史公告</div></div>
        <div v-for="a in announcements" :key="a.id" class="list-row" style="align-items:flex-start">
          <div style="flex:1">
            <div style="font-weight:600">{{ a.title }}</div>
            <div class="text-sm text-2 truncate">{{ a.content }}</div>
          </div>
          <span class="text-xs text-3">{{ fmtTime(a.created_at).slice(0,10) }}</span>
          <button v-if="can('announcement.delete')" class="btn btn-sm btn-danger"
                  style="margin-left:8px" @click="removeAnnouncement(a)">删除</button>
        </div>
      </div>
    </div>

    <!-- 成员编辑弹窗 -->
    <modal v-if="editUser" :title="'管理成员 · ' + editUser.username" wide scroll-body @close="closeUser">
      <div class="flex items-center gap-3 mb-4">
        <avatar :name="editUser.nickname || editUser.username" size="lg" :src="(editUser || {}).avatar"></avatar>
        <div style="line-height:1.55">
          <div class="flex items-center gap-2">
            <b>{{ editUser.nickname || editUser.username }}</b>
            <span class="role-tag" :class="'rt-' + editUser.role">{{ roleName(editUser.role) }}</span>
            <span v-if="editUser.is_me" class="text-xs text-3">这是我</span>
          </div>
          <div class="text-xs text-3">
            ID {{ editUser.id }} · 注册于 {{ fmtTime(editUser.created_at).slice(0,10) }} · 提交 {{ editUser.subs }} 次
          </div>
        </div>
      </div>

      <div v-if="!editUser.manageable" class="notice notice-warn mb-3">
        这个账号的级别不低于你，只能查看资料，不能做任何修改。
      </div>

      <div class="sec-title">基本资料</div>
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">用户名（登录用）</label>
          <input class="input mono" v-model="editUser.username" :disabled="!canEdit('rename')">
          <div class="hint">改名后旧用户名立刻无法登录；已登录的会话不受影响。</div>
        </div>
        <div class="field">
          <label class="label">昵称（站内展示）</label>
          <input class="input" v-model="editUser.nickname" :disabled="!canEdit('rename')">
          <div class="hint">留空会回落成用户名。</div>
        </div>
        <div class="field">
          <label class="label">名字颜色</label>
          <select class="select" v-model="editUser.name_color" :disabled="!canEdit('tag')">
            <option value="">自动（当前 {{ tagColorName(editUser.color) }}）</option>
            <option v-for="c in palette" :key="c.key" :value="c.key">{{ c.label }}名 · {{ c.hint }}</option>
          </select>
          <div class="hint">留空即按角色与 Rating 自动上色。棕名请走封禁，会自动挂「作弊者」。</div>
        </div>
      </div>

      <div class="sec-title">标签</div>
      <div class="tag-editor" :class="{ 'is-off': !canEdit('tag') }">
        <span v-for="(t, i) in editUser.tags" :key="t.t" class="uname-tag tag-chip"
              :class="t.c ? 'ut-' + t.c : ''">
          <button type="button" class="tag-dot" :class="t.c ? 'ut-bg-' + t.c : ''"
                  :title="'换颜色（当前' + tagColorName(t.c) + '）'"
                  :disabled="!canEdit('tag')" @click="nextTagColor(i)"></button>{{ t.t }}<button
                  type="button" class="tag-x" :disabled="!canEdit('tag')" @click="removeTag(i)">×</button>
        </span>
        <input v-if="canEdit('tag') && editUser.tags.length < 5" class="tag-input"
               v-model="tagDraft" maxlength="12" placeholder="输入标签后回车"
               @keydown.enter.prevent="addTag()">
        <span v-if="!editUser.tags.length && !canEdit('tag')" class="text-3 text-sm">没有标签</span>
      </div>
      <div class="tag-presets" v-if="canEdit('tag') && availablePresets.length">
        <span class="text-xs text-3" style="align-self:center">快选</span>
        <button v-for="p in availablePresets" :key="p.t" type="button"
                class="preset-btn" @click="addTag(p.t, p.c)">{{ p.t }}</button>
      </div>
      <div class="hint mt-2">
        最多 5 个、每个不超过 12 字，显示在名字右边。封禁中的人不能被摘掉「作弊者」，解封时会自动摘掉。
      </div>

      <div class="sec-title">头像</div>
      <div class="flex items-center gap-3">
        <avatar :name="editUser.nickname || editUser.username" size="lg"
                :src="editUser.avatar_locked ? '' : editUser.avatar"></avatar>
        <div style="flex:1">
          <template v-if="editUser.avatar_locked">
            <div class="notice notice-warn mb-2">该成员的头像功能已被停用，已上传的头像也不再展示。</div>
            <button v-if="can('user.ban') && editUser.manageable" class="btn btn-sm btn-primary"
                    @click="setAvatarLock(editUser, false)">恢复头像功能</button>
          </template>
          <template v-else>
            <div class="text-sm text-2 mb-2">
              {{ editUser.avatar ? '已设置自定义头像' : '未设置头像（显示首字母色块）' }}
            </div>
            <button v-if="can('user.ban') && editUser.manageable" class="btn btn-sm btn-danger"
                    @click="setAvatarLock(editUser, true)">一键停用头像</button>
            <div v-else class="hint-text">你没有「封禁 / 解封成员」权限，不能停用头像。</div>
          </template>
        </div>
      </div>

      <div class="sec-title">账号与安全</div>
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">重置密码</label>
          <input class="input" v-model="pwReset" :disabled="!canEdit('password')"
                 placeholder="留空表示不修改，至少 8 位，含字母和数字">
        </div>
        <div class="field">
          <label class="label">邮箱</label>
          <input v-if="'email' in editUser" class="input" v-model="editUser.email"
                 :disabled="!canEdit('email')" placeholder="留空表示清空">
          <div v-else class="hint">你的账号没有「查看与修改邮箱」权限。</div>
        </div>
      </div>

      <div class="sec-title">角色与权限</div>
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">角色</label>
          <select class="select" v-model="editUser.role" :disabled="!canEdit('role')" @change="onRoleChange">
            <option v-for="r in roleOptions()" :key="r.key" :value="r.key">{{ r.name }}</option>
          </select>
          <div class="hint">{{ (permCatalog.roles.find(r => r.key === editUser.role) || {}).desc }}</div>
        </div>
        <div class="field">
          <label class="label">有效权限</label>
          <div class="text-sm text-2">
            角色默认 {{ (permCatalog.templates[editUser.role] || []).length }} 项
            <span v-if="editUser.permsAdd.length"> · 额外授予 {{ editUser.permsAdd.length }} 项</span>
            <span v-if="editUser.permsDel.length"> · 单独收回 {{ editUser.permsDel.length }} 项</span>
          </div>
          <div class="hint">每一项彼此独立，勾上即可用，取消即不可用。</div>
          <button v-if="canEdit('perm') && (editUser.permsAdd.length || editUser.permsDel.length)"
                  class="btn btn-sm mt-2" @click="resetPerms">恢复角色默认</button>
        </div>
      </div>

      <div v-if="editUser.role === 'owner'" class="notice mb-3">
        站长恒为全权，权限矩阵对站长不生效，也无法被降级。
      </div>

      <template v-if="canEdit('perm') && (permCatalog.presets || []).length">
        <div class="sec-title">按岗位一键套用</div>
        <div class="preset-row">
          <button v-for="pr in permCatalog.presets" :key="pr.key" type="button"
                  class="preset-btn" :style="presetActive(pr) ? 'border-color:var(--brand);color:var(--brand-ink);background:var(--brand-soft)' : ''"
                  :title="pr.desc" @click="applyPreset(pr)">{{ pr.name }}</button>
        </div>
        <div class="hint">套用只改下面的勾选，不换角色；套完还能继续逐个微调。</div>
      </template>

      <div class="perm-grid">
        <div class="perm-group" v-for="g in permGroups" :key="g.key">
          <div class="perm-group-title">{{ g.name }}</div>
          <label class="perm-item" v-for="p in g.items" :key="p.key"
                 :class="{ on: permChecked(p.key), disabled: !canEdit('perm') }">
            <input type="checkbox" :checked="permChecked(p.key)" :disabled="!canEdit('perm')"
                   @change="togglePerm(p.key, $event.target.checked)">
            <span class="perm-text">
              <span class="perm-name">{{ p.name }}</span>
              <span class="perm-desc">{{ p.desc }}</span>
            </span>
          </label>
        </div>
      </div>
      <div v-if="!canEdit('perm') && editUser.manageable" class="hint mt-2">
        你没有「单独授予/收回权限」的能力，上面的勾选框只是展示。
      </div>

      <template v-if="can('user.ban') && !editUser.is_me && editUser.role !== 'owner'">
        <div class="sec-title" style="color:var(--err)">封禁</div>
        <div v-if="editUser.banned" class="notice notice-warn mb-3">
          该账号已被封禁<span v-if="editUser.ban_reason">：{{ editUser.ban_reason }}</span>。
          <template v-if="editUser.ban_until">将于 {{ fmtTime(editUser.ban_until) }} 自动解封。</template>
          <template v-else>这是永久封禁。</template>
          封禁期间只能浏览，不能提交代码、发帖或建工单。
        </div>
        <div v-else class="flex gap-3 items-end mb-3">
          <div class="field" style="flex:0 0 160px;margin:0">
            <label class="label">封禁时长</label>
            <select class="select" v-model.number="banDays">
              <option :value="1">1 天</option>
              <option :value="3">3 天</option>
              <option :value="7">7 天</option>
              <option :value="30">30 天</option>
              <option :value="0">永久</option>
            </select>
          </div>
          <div class="hint" style="padding-bottom:6px">
            封禁不会删号，也不影响历史提交与榜单；到点自动解封，也可以随时手动解除。
          </div>
        </div>
        <div class="flex gap-2 items-end">
          <div class="field" style="flex:1;margin:0">
            <label class="label">封禁原因（会展示给本人）</label>
            <input class="input" v-model="banReason" maxlength="60"
                   placeholder="例如：抄袭题解 / 恶意提交">
          </div>
          <button v-if="!editUser.banned" class="btn btn-danger" @click="setBanned(editUser, true)">封禁</button>
          <button v-else class="btn btn-primary" @click="setBanned(editUser, false)">解除封禁</button>
        </div>
      </template>

      <template #foot>
        <button class="btn" @click="closeUser">取消</button>
        <button class="btn btn-primary" @click="saveUser" :disabled="userSaving">
          {{ userSaving ? '保存中…' : '保存' }}
        </button>
      </template>
    </modal>

    <!-- 新建成员弹窗 -->
    <modal v-if="newUser" title="新建成员" @close="newUser = null">
      <div class="notice mb-3">
        这里开的号跳过邮箱验证，密码由你设定后线下告知本人。适合给班级、比赛现场发号。
      </div>
      <div class="cat-pick mb-3">
        <button type="button" class="cat-pick-item simple" :class="{ on: userFormMode === 'one' }"
                @click="switchUserForm('one')">单个开号</button>
        <button type="button" class="cat-pick-item simple" :class="{ on: userFormMode === 'batch' }"
                @click="switchUserForm('batch')">批量开号</button>
      </div>

      <template v-if="userFormMode === 'one'">
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">用户名（登录用）</label>
          <input class="input mono" v-model="newUser.username" placeholder="3-20 位字母数字下划线">
        </div>
        <div class="field">
          <label class="label">昵称</label>
          <input class="input" v-model="newUser.nickname" placeholder="留空同用户名">
        </div>
      </div>
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">初始密码</label>
          <div class="flex gap-2">
            <input class="input mono" style="flex:1" v-model="newUser.password" placeholder="至少 8 位，含字母和数字">
            <button class="btn btn-sm" type="button" @click="fillRandomPassword" title="生成随机密码">🎲 随机</button>
          </div>
        </div>
        <div class="field">
          <label class="label">邮箱（选填）</label>
          <input class="input" v-model="newUser.email" placeholder="可留空">
        </div>
      </div>
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">角色</label>
          <select class="select" v-model="newUser.role">
            <option v-for="r in roleOptions().filter(r => r.key !== 'owner')" :key="r.key" :value="r.key">{{ r.name }}</option>
          </select>
        </div>
        <div class="field">
          <label class="label">头衔（选填）</label>
          <input class="input" v-model="newUser.tag" maxlength="12" placeholder="例如：2024 级">
        </div>
      </div>
      </template>

      <template v-else-if="batchUsers">
      <div class="field">
        <label class="label">名单（一行一个）</label>
        <textarea class="textarea mono" rows="9" v-model="batchUsers.text"
                  placeholder="张三 abc123456&#10;李四&#10;王五, xyz789xyz&#10;# 以 # 开头的行会被忽略&#10;&#10;只写用户名时密码自动生成，结果页可一次复制"></textarea>
        <div class="hint-text">每行「用户名」或「用户名 密码」，空格、逗号、制表符都能当分隔符；支持汉字用户名。</div>
      </div>
      <div class="grid grid-2 gap-3">
        <div class="field">
          <label class="label">统一角色</label>
          <select class="select" v-model="batchUsers.role" :disabled="batchUsers.busy">
            <option v-for="r in roleOptions().filter(r => r.key !== 'owner')" :key="r.key" :value="r.key">{{ r.name }}</option>
          </select>
        </div>
        <div class="field" v-if="batchUsers.done">
          <label class="label">结果</label>
          <div class="text-sm">成功 <b style="color:var(--ok)">{{ batchUsers.done.ok }}</b> / {{ batchUsers.done.total }}
            <template v-if="batchUsers.done.fail">，失败 <b style="color:var(--err)">{{ batchUsers.done.fail }}</b></template>
          </div>
        </div>
      </div>
      <div v-if="batchUsers.done && batchUsers.results.length" class="batch-result mb-2">
        <div class="flex items-center mb-1">
          <span class="text-xs text-3">账号密码清单（请保存后再关闭）</span>
          <button class="btn btn-sm ml-auto" @click="copyBatchResult">复制全部</button>
        </div>
        <pre class="mono text-xs">{{ batchUsers.results.map(r => r.username + '  ' + r.password).join('\\n') }}</pre>
      </div>
      <div v-if="batchUsers.fails.length" class="notice notice-warn mb-2">
        <div v-for="(f, i) in batchUsers.fails" :key="i" class="text-sm">✗ {{ f.line }} —— {{ f.why }}</div>
      </div>
      </template>
      <template #foot>
        <button class="btn" @click="newUser = null">{{ userFormMode === 'batch' ? '关闭' : '取消' }}</button>
        <button v-if="userFormMode === 'one'" class="btn btn-primary"
                @click="createUser" :disabled="newUserBusy">
          {{ newUserBusy ? '创建中…' : '创建' }}
        </button>
        <button v-else class="btn btn-primary" @click="createUsersBatch"
                :disabled="!batchUsers || batchUsers.busy">
          {{ batchUsers && batchUsers.busy
             ? '创建中（' + (batchUsers.results.length + batchUsers.fails.length) + '）…' : '全部创建' }}
        </button>
      </template>
    </modal>

    <!-- 题目编辑弹窗 -->
    <div v-if="editing" class="modal-mask" @click.self="editing = null" style="align-items:flex-start;padding-top:30px">
      <div class="modal modal-lg" style="max-width:960px">
        <div class="modal-head"><h3 style="font-size:17px">{{ editing.id ? '编辑题目' : '新建题目' }}</h3></div>
        <div class="modal-body">
          <div v-if="editing.id && !can('problem.edit')" class="notice mb-3">
            你只有查看权限，下面的内容为只读；<span v-if="can('problem.publish')">可见性仍可单独调整。</span>
          </div>
          <fieldset class="plain-set" :disabled="!!editing.id && !can('problem.edit')">
          <div class="grid grid-2 gap-3">
            <div class="field"><label class="label">题目编号</label><input class="input" v-model="editing.code" placeholder="留空自动生成"></div>
            <div class="field"><label class="label">标题</label><input class="input" v-model="editing.title"></div>
          </div>
          <div class="grid grid-3 gap-3">
            <div class="field"><label class="label">难度</label>
              <select class="select" v-model="editing.difficulty">
                <option v-for="d in meta.difficulties" :key="d" :value="d">{{ d }}</option>
              </select>
            </div>
            <div class="field"><label class="label">时间限制 (ms)</label><input class="input" type="number" v-model="editing.time_limit"></div>
            <div class="field"><label class="label">内存限制 (MB)</label><input class="input" type="number" v-model="editing.memory_limit"></div>
          </div>
          <div class="grid grid-3 gap-3">
            <div class="field"><label class="label">标签（逗号分隔）</label><input class="input" v-model="editing.tags" placeholder="动态规划,二分"></div>
            <div class="field"><label class="label">判题模式</label>
              <select class="select" v-model="editing.compare_mode">
                <option value="exact">严格比较</option>
                <option value="token">忽略空白</option>
                <option value="float">浮点比较</option>
                <option value="spj">SPJ 特判</option>
              </select>
            </div>
            <div class="field"><label class="label">可见性</label>
              <select class="select" v-model="editing.visible" :disabled="!can('problem.publish')">
                <option :value="1">公开</option><option :value="0">隐藏</option>
              </select>
              <div v-if="!can('problem.publish')" class="hint">没有「题目上下架」权限，此项不可改</div>
            </div>
          </div>
          <label class="flex gap-2 items-center mb-2" style="cursor:pointer" title="OI 式计分">
            <input type="checkbox" v-model="editing.partial" style="flex:none">
            <span class="text-sm">OI 部分分：跑完全部测试点，按通过数计分（不再首个错误点即判 WA）</span>
          </label>
          <div v-if="editing.compare_mode === 'spj'" class="spj-box mb-3">
            <div class="card-title mb-2" style="font-size:13.5px">SPJ 评测器</div>
            <div class="grid grid-2 gap-3 mb-2">
              <div class="field"><label class="label">评测器语言</label>
                <select class="select" v-model="editing.spj_lang">
                  <option value="python3">Python 3</option>
                  <option value="cpp">C++ 17</option>
                </select>
              </div>
              <div class="field"><label class="label">评测时限</label>
                <input class="input" disabled :value="(Math.max(Number(editing.time_limit)*2/1000, 5)).toFixed(0) + ' 秒（自动）'">
              </div>
            </div>
            <div class="field"><label class="label">评测器源码</label>
              <textarea class="textarea mono" rows="7" v-model="editing.spj_code"
                placeholder="参数：argv[1]=输入文件 argv[2]=选手输出 argv[3]=标准输出&#10;退出码 0 = AC；非 0 = WA（stderr 会作为提示展示给选手）"></textarea>
              <div class="hint">协议：命令行参数依次是 输入文件 / 选手输出 / 标准输出；退出码 0 判 AC，非 0 判 WA，stderr 前 300 字会展示给选手。评测器源码不会泄露给普通用户。</div>
            </div>
          </div>
          <div class="field"><label class="label">题目描述（Markdown，支持 $LaTeX$）</label>
            <textarea class="textarea" rows="5" v-model="editing.description"></textarea></div>
          <div class="grid grid-2 gap-3">
            <div class="field"><label class="label">输入格式</label><textarea class="textarea" rows="3" v-model="editing.input_format"></textarea></div>
            <div class="field"><label class="label">输出格式</label><textarea class="textarea" rows="3" v-model="editing.output_format"></textarea></div>
          </div>
          <div class="field"><label class="label">提示</label><textarea class="textarea" rows="2" v-model="editing.hint"></textarea></div>

          <div class="card-title mt-3 mb-2">样例</div>
          <div v-for="(s, i) in editing.samples" :key="'s' + i" class="grid grid-2 gap-2 mb-2">
            <div><div class="text-xs text-3 mb-1">样例输入 #{{ i+1 }}</div>
              <textarea class="textarea mono" rows="2" v-model="s.input"></textarea></div>
            <div><div class="text-xs text-3 mb-1">样例输出 #{{ i+1 }}</div>
              <textarea class="textarea mono" rows="2" v-model="s.output"></textarea></div>
          </div>
          <button class="btn btn-sm" @click="addRow(editing.samples)">+ 添加样例</button>
          </fieldset>

          <template v-if="can('testcase.edit')">
          <div class="card-title mt-4 mb-2">测试数据（zip 数据包）</div>
          <div class="mb-3" style="border:1px dashed var(--border);border-radius:10px;padding:10px 12px">
            <div class="flex items-center gap-3">
              <div style="flex:1">
                <b class="text-sm">整包上传（推荐）</b>
                <div class="text-xs text-3 mt-1" style="line-height:1.7">
                  zip 内放成对的 <code class="mono">x.in / x.out</code>（或 <code class="mono">.ans</code>），单包 ≤ 16 MB。<br>
                  <template v-if="dataInfo">当前：<b>{{ dataInfo.cases }} 组测试点</b><span v-if="editing.has_data || dataToken">，判题以数据包为准</span></template>
                  <template v-else>当前：未上传数据包<span v-if="editing.id">（可在下面逐条录入）</span><span v-else>（保存后判题会提示缺数据）</span></template>
                </div>
              </div>
              <label class="btn btn-sm" style="cursor:pointer">
                {{ dataUploading ? '上传中…' : (dataInfo ? '重新上传' : '上传 zip') }}
                <input type="file" accept=".zip" style="display:none"
                       :disabled="dataUploading" @change="uploadProblemData">
              </label>
              <button v-if="editing.id && dataInfo" class="btn btn-sm btn-danger" @click="removeProblemData">删除</button>
            </div>
            <div v-if="editing.id && dataInfo" class="mt-2">
              <data-package :problem-id="editing.id" :cases="dataInfo.cases" :bytes="editing.data_bytes"></data-package>
            </div>
          </div>
          <div class="flex items-center gap-2 mb-2">
            <button type="button" class="btn btn-sm" @click="tcManual = !tcManual">
              {{ tcManual ? '收起逐条录入' : '逐条录入测试点（少量数据时用）' }}
            </button>
            <span v-if="dataInfo" class="text-xs text-3">已有数据包时，逐条录入不会生效</span>
          </div>
          <template v-if="tcManual">
          <div v-for="(t, i) in editing.testcases" :key="'t' + i" class="mb-2" style="border:1px solid var(--border);border-radius:8px;padding:8px 10px">
            <div class="flex items-center mb-1">
              <span class="text-xs text-3">测试点 #{{ i+1 }}<span v-if="dataInfo" class="text-3">（数据包优先，此行不会参与判题）</span></span>
              <button class="btn btn-sm btn-danger ml-auto" @click="removeRow(editing.testcases, i)">删除</button>
            </div>
            <div class="grid grid-2 gap-2">
              <textarea class="textarea mono" rows="2" v-model="t.input" placeholder="输入数据"></textarea>
              <textarea class="textarea mono" rows="2" v-model="t.output" placeholder="期望输出"></textarea>
            </div>
          </div>
          <button class="btn btn-sm" @click="addRow(editing.testcases)">+ 添加测试点</button>
          </template>
          </template>
          <div v-else class="hint mt-3">你没有「编辑测试数据」的权限，测试点不会随本次保存一起修改。</div>
        </div>
        <div class="modal-foot">
          <button class="btn" @click="editing = null">取消</button>
          <button class="btn btn-primary" @click="saveProblem"
                  :disabled="saving || (editing.id && !can('problem.edit') && !can('problem.publish'))">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="dead" class="dead-mask">
      <div class="card card-pad center" style="max-width:440px;padding:34px 28px">
        <div style="font-size:36px;line-height:1">⏻</div>
        <h2 style="margin:12px 0 6px">服务已停止</h2>
        <p class="text-sm text-2" style="line-height:1.8">
          端口已经释放，所有人都无法访问。<br>
          需要恢复时在服务器上执行：
        </p>
        <div class="mono" style="margin-top:10px;padding:9px 12px;border-radius:8px;background:var(--bg-soft);font-size:12.5px">
          cd oj &amp;&amp; ./run.sh start
        </div>
      </div>
    </div>
  </div>`,
};

/* ---------------------------- 投稿中心 ---------------------------- */
/* 成员出题的唯一入口：题面 + zip 测试数据一起交，走非公开工单，
   管理员审过之后这里会变成「已通过」并直接链到新题目。
   审核人（problem.create + testcase.edit）在同一页看到待审队列，边看边批。 */
const ContributeView = {
  components: { DiffTag },
  data() {
    return {
      loading: true, mine: [], pending: [], pendingTotal: 0,
      difficulties: ['入门', '普及-', '普及/提高-', '普及+/提高', '提高', '提高+/省选-', '省选/NOI-', 'NOI/NOI+/CTSC'],
      // 投稿表单
      modal: false, saving: false, uploading: false, data: null, form: null,
      // 审核：通过时可改编号与难度，驳回要写理由
      patch: {}, busy: 0, rejectId: 0, rejectNote: '', reviewer: false,
      // ---- 自建私有题目：先建题自测，再提「题目上线」工单进主库
      myProblems: [], editId: 0, savingPrivate: false, visSaving: 0,
    };
  },
  computed: {
    signedIn() { return !!store.user; },
    // 可审人：服务端只返回有权审的类别，所以拿到非空队列就等于有审核权
    canReview() { return this.reviewer; },
    counts() {
      const c = { pending: 0, approved: 0, rejected: 0 };
      this.mine.forEach(m => { if (c[m.state] !== undefined) c[m.state] += 1; });
      return c;
    },
  },
  async created() {
    this.load();
    Api.get('/meta').then(m => { if (m && m.difficulties && m.difficulties.length) this.difficulties = m.difficulties; })
      .catch(() => {});
    // 从题库页带 ?new=1 过来时直接开表单
    if (/[?&]new=1/.test(location.hash) && store.user) this.openForm();
  },
  methods: {
    timeAgo, fmtTime,
    async load() {
      if (!store.user) { this.loading = false; return; }
      this.loading = true;
      try {
        const [mine, pend, myp] = await Promise.all([
          Api.get('/contribute/mine'),
          Api.get('/contribute/pending').catch(() => ({ items: [], total: 0 })),
          // 自己的题目（含私有题）：题库接口的 mine=1 会把未公开的也带上
          Api.get('/problems?mine=1&size=100').catch(() => ({ items: [] })),
        ]);
        this.mine = mine.items || [];
        this.pending = pend.items || [];
        this.pendingTotal = pend.total || 0;
        this.reviewer = this.pendingTotal > 0;
        this.myProblems = myp.items || [];
        pend.items.forEach(p => { if (!this.patch[p.id]) this.patch[p.id] = { code: p.code || '', difficulty: p.difficulty || '普及-' }; });
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    login() { window.dispatchEvent(new CustomEvent('oj-login')); },

    // ---------------- 自建私有题目（先建题自测，审核走「题目上线」工单）
    openForm() {
      if (!store.user) return this.login();
      this.editId = 0;
      this.form = {
        code: '', title: '', difficulty: '普及-', tags: '', description: '',
        input_format: '', output_format: '', hint: '',
        time_limit: 1000, memory_limit: 256, compare_mode: 'exact', partial: 0,
        samples: [{ input: '', output: '' }],
      };
      this.data = null;
      this.modal = true;
    },
    async savePrivate() {
      const f = this.form;
      if (!f.title.trim()) return toast('请填写题目标题', 'err');
      if (!f.description.trim()) return toast('请填写题目描述', 'err');
      if (!this.editId && (!this.data || !this.data.token))
        return toast('私有题目也要能评测：请先上传测试数据压缩包', 'err');
      this.savingPrivate = true;
      try {
        const body = Object.assign({}, f, {
          tags: Array.isArray(f.tags) ? f.tags.join(',') : f.tags,
          data_token: this.data ? this.data.token : '',
        });
        delete body.kind;
        let d;
        if (this.editId) {
          d = await Api.put('/problems/' + this.editId, body);
          toast('私有题目已保存（' + (this.data ? '已更新数据包' : '数据包保持不变') + '）', 'ok');
        } else {
          d = await Api.post('/problems', body);
          toast('私有题目已创建！去题目页自测，准备好后提交「题目上线」工单', 'ok');
        }
        this.modal = false;
        await this.load();
        if (!this.editId && d.id) location.hash = '#/problem/' + d.id;
        this.editId = 0;
      } catch (e) { toast(e.message, 'err'); }
      this.savingPrivate = false;
    },
    async editMyProblem(p) {
      try {
        const d = await Api.get('/problems/' + p.id);
        this.editId = p.id;
        this.form = {
          code: d.code, title: d.title, difficulty: d.difficulty,
          tags: (d.tags || []).join(','),
          description: d.description || '', input_format: d.input_format || '',
          output_format: d.output_format || '', hint: d.hint || '',
          time_limit: d.time_limit, memory_limit: d.memory_limit,
          compare_mode: d.compare_mode || 'exact', partial: d.partial ? 1 : 0,
          samples: (d.samples && d.samples.length) ? d.samples : [{ input: '', output: '' }],
        };
        // 已上传过的数据包拿不回来（zip 不回传），只有重新上传才会覆盖
        this.data = null;
        this.modal = true;
      } catch (e) { toast(e.message, 'err'); }
    },
    copyProblemLink(p) {
      const url = location.origin + location.pathname + '#/problem/' + p.id;
      const done = () => toast('链接已复制：' + url, 'ok');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, () => toast(url, 'ok'));
      } else { toast(url, 'ok'); }
    },
    reqTicket(p) {
      // 跳到工单页并预填题目链接，QQ 等字段在弹窗里填
      location.hash = '#/tickets?prob=' + p.id;
    },
    // 作者自己切「公开 / 隐藏」。只影响「链接能不能打开」，不动可见性（进不进题库）
    async toggleVisibility(p) {
      const next = p.visibility === 'public' ? 'hidden' : 'public';
      this.visSaving = p.id;
      try {
        await Api.post('/problems/' + p.id + '/visibility', { visibility: next });
        p.visibility = next;
        toast(next === 'public'
          ? '已设为公开：拿到链接的人可以打开和提交（题库里仍然看不到）'
          : '已设为隐藏：只有你和题目管理员能打开', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.visSaving = 0;
    },
    async deleteProblem(p) {
      if (!confirm('确定删除私有题目 ' + p.code + '「' + p.title + '」？\n'
                   + '题面、测试数据会一起删除，不可恢复。')) return;
      try {
        await Api.del('/problems/' + p.id);
        this.myProblems = this.myProblems.filter(x => x.id !== p.id);
        toast('已删除', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    addSample() { this.form.samples.push({ input: '', output: '' }); },
    delSample(i) { this.form.samples.splice(i, 1); if (!this.form.samples.length) this.addSample(); },
    async pickZip(ev) {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      if (!/\.zip$/i.test(file.name)) return toast('请选择 .zip 压缩包', 'err');
      this.uploading = true;
      try {
        const d = await Api.upload('/uploads/testdata', file);
        this.data = { token: d.token, cases: d.cases, bytes: d.bytes, name: file.name, missing: d.missing || [] };
        if ((d.missing || []).length) toast('已上传，但有 ' + d.missing.length + ' 个测试点缺少输出文件', 'err');
        else toast('数据包上传成功：' + d.cases + ' 组测试点', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.uploading = false;
    },
    async submit() {
      const f = this.form;
      if (!f.title.trim()) return toast('请填写题目标题', 'err');
      if (!f.description.trim()) return toast('请填写题目描述', 'err');
      if (!f.samples.some(s => (s.input || '').trim())) return toast('请至少给出一组样例', 'err');
      if (!this.data || !this.data.token) return toast('请上传测试数据压缩包', 'err');
      this.saving = true;
      try {
        const d = await Api.post('/tickets', {
          title: '投稿：' + f.title.trim(),
          content: '题目投稿，题面与测试数据见申报内容。',
          category: 'problem', private: true,
          form: Object.assign({}, f, {
            kind: 'problem',
            data: { token: this.data.token, cases: this.data.cases },
          }),
        });
        this.modal = false;
        toast('投稿已提交，等待管理员审核', 'ok');
        await this.load();
        location.hash = '#/ticket/' + d.id;
      } catch (e) { toast(e.message, 'err'); }
      this.saving = false;
    },

    // ---------------- 审核
    async approve(c) {
      const p = this.patch[c.id] || {};
      this.busy = c.id;
      try {
        const r = await Api.post('/tickets/' + c.id + '/review', {
          action: 'approve',
          patch: { code: (p.code || '').trim(), difficulty: p.difficulty },
        });
        toast('已通过，题目 ' + r.code + ' 已入库', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.busy = 0;
    },
    askReject(c) { this.rejectId = c.id; this.rejectNote = ''; },
    async doReject() {
      const note = (this.rejectNote || '').trim();
      if (!note) return toast('请写一句驳回理由，投稿人要看得到', 'err');
      this.busy = this.rejectId;
      try {
        await Api.post('/tickets/' + this.rejectId + '/review', { action: 'reject', note });
        toast('已驳回', 'ok');
        this.rejectId = 0;
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.busy = 0;
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">投稿中心</h1>
        <div class="page-sub">自己出题：可以先建私有题目自测，再提工单申请进主库；或直接投稿送审</div>
      </div>
      <div class="flex gap-2">
        <button v-if="!signedIn" class="btn btn-primary" @click="login">登录后投稿</button>
        <button v-else class="btn btn-primary" @click="openForm">＋ 新建题目</button>
      </div>
    </div>

    <div v-if="!signedIn" class="card card-pad center" style="padding:44px 24px">
      <div style="font-size:34px;line-height:1">📝</div>
      <h2 style="margin:12px 0 6px;font-size:17px">登录后可以投稿题目</h2>
      <p class="text-sm text-2" style="line-height:1.8;max-width:420px;margin:0 auto">
        投稿需要署你的名字，也方便你在审核结果出来后收到通知。<br>数据和题目都会保留在你的账号下。
      </p>
      <button class="btn btn-primary" style="margin-top:16px" @click="login">登录 / 注册</button>
    </div>

    <template v-else>
      <!-- 状态概览 -->
      <div class="ct-stats mb-4">
        <div class="ct-stat">
          <div class="ct-num">{{ counts.pending }}</div><div class="ct-label">待审核</div>
        </div>
        <div class="ct-stat ok">
          <div class="ct-num">{{ counts.approved }}</div><div class="ct-label">已通过</div>
        </div>
        <div class="ct-stat bad">
          <div class="ct-num">{{ counts.rejected }}</div><div class="ct-label">未通过</div>
        </div>
        <div class="ct-stat" v-if="reviewer">
          <div class="ct-num" style="color:var(--warn, #d97706)">{{ pendingTotal }}</div>
          <div class="ct-label">等你审核</div>
        </div>
      </div>

      <!-- 待审核队列（仅审核人可见） -->
      <div v-if="pendingTotal" class="card mb-4 ct-review">
        <div class="card-head">
          <div class="card-title">待审核投稿 <span class="tab-badge">{{ pendingTotal }}</span></div>
          <span class="text-xs text-3">通过后自动建题，编号与难度可以在这里定</span>
        </div>
        <div class="ct-review-list">
          <div v-for="c in pending" :key="c.id" class="ct-review-item">
            <div class="ct-review-main">
              <div class="flex items-center gap-2 flex-wrap">
                <a :href="'#/ticket/' + c.id" style="font-weight:640;font-size:14.5px">{{ c.p_title }}</a>
                <span class="ct-state st-pending">待审核</span>
                <span v-if="!c.data_ok" class="ct-state st-bad">数据包丢失</span>
                <span class="tag">{{ c.difficulty || '未定难度' }}</span>
                <span class="tag">{{ c.cases }} 组测试点</span>
              </div>
              <div class="text-xs text-3 mt-1">
                投稿人 <b>{{ c.nickname || c.username }}</b> · {{ timeAgo(c.created_at) }}
                <template v-if="c.tags"> · {{ c.tags }}</template>
              </div>
            </div>
            <div class="ct-review-ops">
              <input class="input input-sm mono" style="width:92px" v-model="patch[c.id].code"
                     :placeholder="c.code || '编号自动'">
              <select class="select select-sm" style="width:120px" v-model="patch[c.id].difficulty">
                <option v-for="d in difficulties" :key="d" :value="d">{{ d }}</option>
              </select>
              <button class="btn btn-sm btn-primary" :disabled="busy === c.id" @click="approve(c)">通过</button>
              <button class="btn btn-sm btn-danger" :disabled="busy === c.id" @click="askReject(c)">驳回</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 我的投稿 -->
      <div class="card mb-4">
        <div class="card-head">
          <div class="card-title">我的投稿 <span class="tab-badge">{{ mine.length }}</span></div>
        </div>
        <div v-if="loading"><loading></loading></div>
        <div v-else-if="!mine.length" class="empty">
          <div class="empty-icon">📥</div>
          还没有投过稿；也可以先建私有题目自测，再提「题目上线」工单
        </div>
        <div v-else class="ct-list">
          <div v-for="c in mine" :key="c.id" class="ct-item">
            <div class="ct-item-main">
              <div class="flex items-center gap-2 flex-wrap">
                <b style="font-size:14.5px">{{ c.p_title || c.title }}</b>
                <span class="ct-state" :class="'st-' + c.state">{{ c.state_name }}</span>
                <span class="tag" v-if="c.difficulty">{{ c.difficulty }}</span>
                <span class="tag" v-if="c.cases">{{ c.cases }} 组数据</span>
              </div>
              <div class="text-xs text-3 mt-1">
                提交于 {{ fmtTime(c.created_at).slice(0, 16) }}
                <template v-if="c.review.by"> · 审核人 {{ c.review.by }}</template>
                <template v-if="c.state === 'approved' && c.code"> · 编号 {{ c.code }}</template>
              </div>
              <div v-if="c.state === 'rejected' && c.review.note" class="ct-note">
                未通过原因：{{ c.review.note }}
              </div>
            </div>
            <div class="ct-item-ops">
              <a v-if="c.problem_id" class="btn btn-sm btn-primary" :href="'#/problem/' + c.problem_id">去做题</a>
              <a class="btn btn-sm" :href="'#/ticket/' + c.id">查看工单</a>
            </div>
          </div>
        </div>
      </div>

      <!-- 自建题目（私有，等审核上线） -->
      <div class="card mb-4">
        <div class="card-head">
          <div class="card-title">自建题目 <span class="tab-badge">{{ myProblems.length }}</span></div>
          <span class="text-xs text-3">私有题目只有你自己能看到；「公开」只是允许拿到链接的人打开，进题库仍要走上线工单</span>
        </div>
        <div v-if="!myProblems.length" class="empty">
          <div class="empty-icon">🔒</div>
          还没有自建题目，点右上角「新建题目」→「保存为私有题目」
        </div>
        <div v-else class="ct-list">
          <div v-for="p in myProblems" :key="p.id" class="ct-item">
            <div class="ct-item-main">
              <div class="flex items-center gap-2 flex-wrap">
                <b style="font-size:14.5px" class="mono">{{ p.code }}</b>
                <a :href="'#/problem/' + p.id" style="font-weight:640;font-size:14.5px">{{ p.title }}</a>
                <span v-if="p.visible" class="ct-state st-approved">已在题库</span>
                <span v-else-if="p.visibility === 'public'" class="ct-state vis-public"
                      title="拿到链接的人能打开、能提交，但不会出现在题库列表">公开（链接可见）</span>
                <span v-else class="ct-state vis-hidden" title="只有你和题目管理员能看到">隐藏</span>
                <span class="tag" v-if="p.difficulty">{{ p.difficulty }}</span>
              </div>
              <div class="text-xs text-3 mt-1">
                {{ p.pass_rate }}% 通过率 · {{ p.total_submissions }} 次提交
              </div>
            </div>
            <div class="ct-item-ops">
              <a class="btn btn-sm" :href="'#/problem/' + p.id">做题</a>
              <button v-if="!p.visible" class="btn btn-sm" @click="editMyProblem(p)">编辑</button>
              <button class="btn btn-sm" :disabled="visSaving === p.id"
                      @click="toggleVisibility(p)">
                {{ p.visibility === 'public' ? '设为隐藏' : '设为公开' }}
              </button>
              <button class="btn btn-sm" @click="copyProblemLink(p)">复制链接</button>
              <button v-if="!p.visible" class="btn btn-sm btn-primary" @click="reqTicket(p)">提交上线工单</button>
              <button v-if="!p.visible" class="btn btn-sm" style="color:var(--err)" @click="deleteProblem(p)">删除</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 投稿须知 -->
      <div class="card card-pad">
        <div class="card-title mb-2">投稿须知</div>
        <div class="ct-guide">
          <div class="ct-guide-item">
            <b>1. 题面写清楚</b>
            <span>题目描述用 Markdown，输入输出格式、数据范围、样例都给全。样例至少要有一组。</span>
          </div>
          <div class="ct-guide-item">
            <b>2. 测试数据打包</b>
            <span>每个测试点一组 <code class="mono">1.in / 1.out</code>（<code class="mono">.ans</code> 也行），文件名成对即可，可以放子目录。单包不超过 16 MB。</span>
          </div>
          <div class="ct-guide-item">
            <b>3. 审核与署名</b>
            <span>投稿以非公开工单提交，只有你和工单管理员能看到。通过后题目进入题库并署你的名字，未通过会写明原因。</span>
          </div>
          <div class="ct-guide-item">
            <b>4. 别抄题</b>
            <span>投稿必须是原创或你有权发布的题目。搬运他人题目请注明出处，否则会被驳回。</span>
          </div>
        </div>
      </div>
    </template>

    <!-- 建题 / 投稿表单 -->
    <modal v-if="modal" :title="editId ? '编辑私有题目' : '新建题目'" wide scroll-body @close="modal = false">
      <div class="notice mb-3">
        两条路任选：<b>保存为私有题目</b>——先自测，之后提交「题目上线」工单，管理员标「已完成」后进主库；
        <b>提交投稿送审</b>——以非公开工单交管理员审核，通过后自动进题库并署你的名。
      </div>
      <div class="grid grid-3 gap-3">
        <div class="field"><label class="label">题目标题</label>
          <input class="input" v-model="form.title" placeholder="一句话说明题目"></div>
        <div class="field"><label class="label">难度</label>
          <select class="select" v-model="form.difficulty">
            <option v-for="d in difficulties" :key="d" :value="d">{{ d }}</option>
          </select>
        </div>
        <div class="field"><label class="label">建议编号（选填）</label>
          <input class="input mono" v-model="form.code" placeholder="留给审核人定"></div>
      </div>
      <div class="grid grid-3 gap-3">
        <div class="field"><label class="label">标签（逗号分隔）</label>
          <input class="input" v-model="form.tags" placeholder="模拟,贪心"></div>
        <div class="field"><label class="label">时间限制 (ms)</label>
          <input class="input" type="number" v-model="form.time_limit"></div>
        <div class="field"><label class="label">内存限制 (MB)</label>
          <input class="input" type="number" v-model="form.memory_limit"></div>
      </div>
      <div class="flex gap-4 items-center mb-2">
        <div class="field" style="flex:1;max-width:220px;margin:0">
          <label class="label">判题模式</label>
          <select class="select" v-model="form.compare_mode">
            <option value="exact">严格比较</option>
            <option value="token">忽略空白</option>
            <option value="float">浮点比较</option>
          </select>
        </div>
        <label class="flex gap-2 items-center" style="cursor:pointer;margin-top:14px" title="OI 式计分">
          <input type="checkbox" v-model="form.partial" style="flex:none">
          <span class="text-sm">OI 部分分（按通过测试点数计分）</span>
        </label>
      </div>
      <div class="field"><label class="label">题目描述（Markdown）</label>
        <textarea class="textarea" rows="6" v-model="form.description"
                  placeholder="题面背景、输入输出约定、数据范围……"></textarea></div>
      <div class="grid grid-2 gap-3">
        <div class="field"><label class="label">输入格式</label>
          <textarea class="textarea" rows="2" v-model="form.input_format"></textarea></div>
        <div class="field"><label class="label">输出格式</label>
          <textarea class="textarea" rows="2" v-model="form.output_format"></textarea></div>
      </div>
      <div class="field"><label class="label">提示（选填）</label>
        <textarea class="textarea" rows="2" v-model="form.hint"></textarea></div>

      <div class="card-title mt-3 mb-2">样例</div>
      <div v-for="(s, i) in form.samples" :key="'s' + i" class="grid grid-2 gap-2 mb-2">
        <div>
          <div class="text-xs text-3 mb-1 flex items-center gap-2">
            样例输入 #{{ i + 1 }}
            <button v-if="form.samples.length > 1" class="link-btn" @click="delSample(i)">删除</button>
          </div>
          <textarea class="textarea mono" rows="2" v-model="s.input"></textarea>
        </div>
        <div><div class="text-xs text-3 mb-1">样例输出 #{{ i + 1 }}</div>
          <textarea class="textarea mono" rows="2" v-model="s.output"></textarea></div>
      </div>
      <button class="btn btn-sm" @click="addSample">＋ 添加样例</button>

      <div class="card-title mt-4 mb-2">测试数据（zip 压缩包）</div>
      <div class="hint-text mb-2">
        把每个测试点打包成 <code class="mono">1.in / 1.out</code>（或 <code class="mono">.ans</code>），
        文件名成对即可，支持子目录与任意前缀（如 <code class="mono">data/case3.in</code>）。单包不超过 16 MB。
        <template v-if="editId"><br>编辑时数据包保持不变，重新上传才会覆盖。</template>
      </div>
      <div class="flex items-center gap-3">
        <label class="btn btn-sm" style="cursor:pointer">
          {{ uploading ? '上传中…' : (data ? '重新上传' : '选择 zip 文件') }}
          <input type="file" accept=".zip" style="display:none" :disabled="uploading" @change="pickZip">
        </label>
        <span v-if="data" class="text-sm"><b>{{ data.name }}</b> · {{ data.cases }} 组测试点</span>
        <span v-else-if="editId" class="text-3 text-sm">沿用已上传的数据包</span>
        <span v-else class="text-3 text-sm">尚未上传</span>
      </div>

      <template #foot>
        <button class="btn" @click="modal = false">取消</button>
        <button class="btn btn-primary" :disabled="savingPrivate || uploading" @click="savePrivate">
          {{ savingPrivate ? '保存中…' : (editId ? '保存修改' : '保存为私有题目') }}
        </button>
        <button v-if="!editId" class="btn btn-primary" :disabled="saving || uploading" @click="submit">
          {{ saving ? '提交中…' : '提交投稿送审' }}
        </button>
      </template>
    </modal>

    <!-- 驳回理由 -->
    <modal v-if="rejectId" title="驳回投稿" @close="rejectId = 0">
      <div class="field">
        <label class="label">驳回理由（会展示给投稿人）</label>
        <textarea class="textarea" rows="3" v-model="rejectNote" maxlength="500"
                  placeholder="例如：题面描述不完整、缺少数据范围、与已有题目重复"></textarea>
        <div class="hint">写清楚差在哪，投稿人才知道怎么改。</div>
      </div>
      <template #foot>
        <button class="btn" @click="rejectId = 0">取消</button>
        <button class="btn btn-danger" :disabled="busy === rejectId" @click="doReject">确认驳回</button>
      </template>
    </modal>
  </div>`,
};

/* ---------------------------- 封禁申诉 ---------------------------- */
/* 被封的用户被全站拦截，只剩这一页能用（后端白名单只放行 auth/meta/appeal）。
   所以这个页面必须能独立工作：不拉 /api/home、不依赖导航里的其他接口。
   同一个组件有两个用途：
     · 被封用户：看封禁原因 + 提交申诉 + 查处理结果
     · 申诉管理员：看队列 + 解封 / 驳回（挂在 #/appeals，配合 appeal.handle 权限） */
const AppealView = {
  props: { mode: { type: String, default: 'mine' } },
  data() {
    return {
      loading: true,
      banned: false, banReason: '', banUntil: 0, display: '', username: '',
      items: [],
      content: '', submitting: false,
      // 管理员队列
      queue: [], queueStatus: 'open', reply: {}, busy: 0,
    };
  },
  computed: {
    isAdminView() { return this.mode === 'queue'; },
    canHandle() { return canPerm('appeal.handle') || canPerm('appeal.view'); },
    openCount() { return this.queue.filter(q => q.status === 'open').length; },
    // 已经有一条待处理的就不能再交：后端也会拦（409），但先在前端锁住，
    // 免得用户认真写了两百字才被弹窗告知交不了。
    hasOpen() { return this.items.some(a => a.status === 'open'); },
  },
  async created() { await this.load(); },
  methods: {
    timeAgo, fmtTime,
    async load() {
      this.loading = true;
      if (this.isAdminView) {
        try {
          const d = await Api.get('/appeals?status=' + this.queueStatus);
          this.queue = d.items || [];
        } catch (e) { toast(e.message, 'err'); }
      } else {
        try {
          const d = await Api.get('/appeal/mine');
          this.banned = !!d.banned;
          this.banReason = d.ban_reason || '';
          this.banUntil = d.ban_until || 0;
          this.display = d.display || d.username || '';
          this.username = d.username || '';
          this.items = d.items || [];
        } catch (e) { toast(e.message, 'err'); }
      }
      this.loading = false;
    },
    async submit() {
      if ((this.content || '').trim().length < 20)
        return toast('请把情况写清楚一些（至少 20 个字）', 'err');
      this.submitting = true;
      try {
        await Api.post('/appeal', { content: this.content.trim() });
        this.content = '';
        toast('申诉已提交，管理员处理后会在这里看到回复', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.submitting = false;
    },
    async handle(q, action) {
      const reply = (this.reply[q.id] || '').trim();
      if (!reply) return toast(action === 'approve' ? '请写明解封理由' : '请写明驳回理由', 'err');
      this.busy = q.id;
      try {
        await Api.put('/appeals/' + q.id, { action, reply });
        toast(action === 'approve' ? '已解封' : '已驳回', 'ok');
        this.reply[q.id] = '';
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.busy = 0;
    },
    logout() {
      Api.clearToken();
      store.user = null;
      location.reload();
    },
  },
  template: `
  <!-- ============ 管理员队列 ============ -->
  <div v-if="isAdminView">
    <div class="page-head">
      <div>
        <h1 class="page-title">封禁申诉</h1>
        <div class="page-sub">处理被查封成员的申诉，通过即解封</div>
      </div>
      <select class="select" style="width:130px" v-model="queueStatus" @change="load">
        <option value="open">待处理</option>
        <option value="approved">已解封</option>
        <option value="rejected">已驳回</option>
        <option value="all">全部</option>
      </select>
    </div>
    <div v-if="loading" class="card"><div class="empty">加载中…</div></div>
    <div v-else-if="!queue.length" class="card"><div class="empty">没有申诉</div></div>
    <div v-else class="card">
      <div v-for="q in queue" :key="q.id" class="myc-row">
        <div class="myc-main">
          <div class="flex items-center gap-2" style="flex-wrap:wrap">
            <span class="ct-state"
                  :class="{ 'st-pending': q.status === 'open',
                            'st-approved': q.status === 'approved',
                            'st-rejected': q.status === 'rejected' }">{{ q.status_name }}</span>
            <span v-if="q.still_banned" class="ct-state mc-bad">仍在封禁中</span>
            <a :href="'#/user/' + q.user_id" style="font-weight:640">{{ q.user_display }}</a>
            <span class="text-xs text-3">{{ timeAgo(q.created_at) }}</span>
          </div>
          <div class="myc-note" v-if="q.ban_reason">封禁原因：{{ q.ban_reason }}</div>
          <div class="myc-note">{{ q.content }}</div>
          <div class="myc-note" v-if="q.reply" style="border-left:3px solid var(--brand)">
            处理回复：{{ q.reply }}
          </div>
        </div>
        <div class="myc-ops" v-if="q.status === 'open'">
          <input class="input" style="width:200px" v-model="reply[q.id]"
                 :placeholder="'处理理由（必填）'" maxlength="500">
          <button class="btn btn-sm btn-primary" :disabled="busy === q.id"
                  @click="handle(q, 'approve')">解封</button>
          <button class="btn btn-sm" style="color:var(--err)" :disabled="busy === q.id"
                  @click="handle(q, 'reject')">维持封禁</button>
        </div>
      </div>
    </div>
  </div>

  <!-- ============ 被封用户的申诉页 ============ -->
  <div v-else>
    <div v-if="loading"><loading></loading></div>
    <template v-else>
      <div class="appeal-hero">
        <div class="appeal-icon">⛔</div>
        <h1 class="appeal-title">{{ banned ? '账号已被封禁' : '账号申诉' }}</h1>
        <p class="appeal-sub" v-if="banned">
          {{ display }}，你的账号目前无法进入主站。
          <template v-if="banUntil">解封时间：{{ fmtTime(banUntil) }}（到期自动解除）。</template>
          <template v-else>这是永久封禁。</template>
          如果认为处理有误，可以在下面提交申诉。
        </p>
        <p class="appeal-sub" v-else>
          {{ display }}，你的账号状态正常。
          这里可以查看历史申诉记录，也可以就账号问题留言给管理员。
        </p>
        <div v-if="banned && banReason" class="appeal-reason">
          <span class="appeal-reason-k">封禁原因</span>
          <span>{{ banReason }}</span>
        </div>
      </div>

      <!-- 提交申诉 -->
      <div class="card mb-4">
        <div class="card-head">
          <div class="card-title">提交申诉</div>
          <span class="text-xs text-3" v-if="hasOpen" style="color:var(--warn);font-weight:640">
            已有一条待处理申诉，管理员回复前不能再提交
          </span>
          <span class="text-xs text-3" v-else>请一次性把情况写清楚</span>
        </div>
        <div class="card-pad" style="padding-top:0">
          <div class="field">
            <label class="label">请说明情况（至少 20 字）</label>
            <textarea class="textarea" rows="6" v-model="content" maxlength="5000"
                      :disabled="hasOpen"
                      :placeholder="hasOpen
                        ? '你的上一条申诉还在排队，管理员回复后会在这里出现。'
                        : '说明你的情况：如果是误判，给出可以核实的依据（提交时间、原始笔记、题目出处等）；如果确实违规，也请说明后续如何改正。'"></textarea>
            <div class="hint">{{ (content || '').length }} / 5000</div>
          </div>
          <button class="btn btn-primary" :disabled="submitting || hasOpen" @click="submit">
            {{ submitting ? '提交中…' : (hasOpen ? '等待管理员处理' : '提交申诉') }}
          </button>
        </div>
      </div>

      <!-- 历史记录 -->
      <div class="card">
        <div class="card-head">
          <div class="card-title">我的申诉记录 <span class="tab-badge">{{ items.length }}</span></div>
        </div>
        <div v-if="!items.length" class="empty">还没有提交过申诉</div>
        <div v-else>
          <div v-for="a in items" :key="a.id" class="myc-row">
            <div class="myc-main">
              <div class="flex items-center gap-2">
                <span class="ct-state"
                      :class="{ 'st-pending': a.status === 'open',
                                'st-approved': a.status === 'approved',
                                'st-rejected': a.status === 'rejected' }">{{ a.status_name }}</span>
                <span class="text-xs text-3">#{{ a.id }} · {{ fmtTime(a.created_at) }}</span>
              </div>
              <div class="myc-note">{{ a.content }}</div>
              <div class="myc-note" v-if="a.reply" style="border-left:3px solid var(--brand)">
                管理员回复：{{ a.reply }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="mt-4 flex gap-2">
        <button class="btn btn-sm" @click="logout">退出登录</button>
      </div>
    </template>
  </div>`,
};

/* ============================================================
   我的作品（#/my/works）

   自己的题目 / 比赛 / 题解集中一页看。之前这三样散在「投稿中心」和「比赛 →
   我的比赛」两个入口里，用户问「我自己出的题在哪看」时说不清。
   这里只做总览：每项给关键状态 + 跳到能动手的地方，真正的增删改仍在
   原页面（投稿中心 / 比赛页 / 题解详情），避免同一套逻辑维护两遍。
   ============================================================ */
const WorksView = {
  data() {
    return {
      loading: true, tab: 'problems',
      problems: [], contests: [], solutions: [],
    };
  },
  computed: {
    // 每种作品的「需要注意的」数量，直接显示在 tab 上，省得挨个点
    pubCount() { return this.problems.filter(p => p.visible).length; },
    privCount() { return this.problems.filter(p => !p.visible).length; },
    homeCount() { return this.contests.filter(c => c.on_home).length; },
    solPending() { return this.solutions.filter(s => s.audit === 'pending').length; },
  },
  async created() { await this.load(); },
  methods: {
    timeAgo, fmtTime,
    kindName(k) { return this.contestKindName(k); },
    stateOf(c) {
      if (c.on_home) return { k: 'ok', t: c.rated ? 'Rated 公开赛' : 'Unrated 公开赛' };
      if (c.review === 'pending') return { k: 'wait', t: '待审核' };
      if (c.review === 'rejected') return { k: 'bad', t: '已驳回' };
      return { k: 'priv', t: '未公开' };
    },
    async load() {
      this.loading = true;
      const [p, c, s] = await Promise.all([
        Api.get('/problems?mine=1&size=200').catch(() => ({ items: [] })),
        Api.get('/contests?mine=1').catch(() => ({ items: [] })),
        Api.get('/solutions?mine=1').catch(() => ({ items: [] })),
      ]);
      this.problems = p.items || [];
      this.contests = c.items || [];
      this.solutions = s.items || [];
      this.loading = false;
    },
    async setVis(p) {
      const vis = p.visibility === 'public' ? 'hidden' : 'public';
      try {
        await Api.post('/problems/' + p.id + '/visibility', { visibility: vis });
        p.visibility = vis;
        toast(vis === 'public' ? '已设为公开：拿到链接的人可以打开'
                               : '已设为隐藏：只有你和题目管理员能看', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
    copyLink(p) {
      const url = location.origin + location.pathname + '#/problem/' + p.id;
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
        .then(() => toast('链接已复制，发给谁谁能打开', 'ok'))
        .catch(() => prompt('复制这个链接', url));
    },
    copyInvite(c) {
      const url = location.origin + location.pathname
        + '#/contest/' + c.id + '?code=' + (c.invite_code || '');
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
        .then(() => toast('邀请链接已复制', 'ok'))
        .catch(() => prompt('复制这个链接', url));
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">我的作品</h1>
        <div class="page-sub">你出的题、办的赛、写的题解，都在这里</div>
      </div>
    </div>

    <div class="tabs mb-4">
      <button class="tab" :class="{ on: tab === 'problems' }" @click="tab = 'problems'">
        我的题目 <span class="tab-badge">{{ problems.length }}</span>
      </button>
      <button class="tab" :class="{ on: tab === 'contests' }" @click="tab = 'contests'">
        我的比赛 <span class="tab-badge">{{ contests.length }}</span>
      </button>
      <button class="tab" :class="{ on: tab === 'solutions' }" @click="tab = 'solutions'">
        我的题解 <span class="tab-badge">{{ solutions.length }}</span>
      </button>
    </div>

    <div v-if="loading" class="card"><div class="empty">加载中…</div></div>

    <!-- ============ 题目 ============ -->
    <template v-else-if="tab === 'problems'">
      <div class="notice mb-3">
        自建题目默认<b>不进题库</b>。「公开」只表示拿到链接的人能打开、能提交；
        想让它出现在题库列表里，需要提交上线工单由题目管理员审核。
      </div>
      <div v-if="!problems.length" class="card">
        <div class="empty">
          <div class="empty-icon">📝</div>
          还没有出过题，去「投稿中心」新建一道
        </div>
      </div>
      <div v-else class="card">
        <div v-for="p in problems" :key="p.id" class="myc-row">
          <div class="myc-main">
            <div class="flex items-center gap-2 flex-wrap">
              <b class="mono" style="font-size:14px">{{ p.code }}</b>
              <a :href="'#/problem/' + p.id" class="myc-title" style="margin:0">{{ p.title }}</a>
              <span v-if="p.visible" class="ct-state st-approved">已在题库</span>
              <span v-else-if="p.visibility === 'public'" class="ct-state vis-public">公开（链接可见）</span>
              <span v-else class="ct-state vis-hidden">隐藏</span>
              <span v-if="p.difficulty" class="tag">{{ p.difficulty }}</span>
            </div>
            <div class="text-xs text-3 mt-1">
              {{ p.pass_rate }}% 通过率 · {{ p.total_submissions }} 次提交
              · {{ timeAgo(p.created_at) }}
            </div>
          </div>
          <div class="myc-ops">
            <a class="btn btn-sm" :href="'#/problem/' + p.id">打开</a>
            <button class="btn btn-sm" @click="copyLink(p)">复制链接</button>
            <button v-if="!p.visible" class="btn btn-sm" @click="setVis(p)">
              {{ p.visibility === 'public' ? '设为隐藏' : '设为公开' }}
            </button>
            <a v-if="!p.visible" class="btn btn-sm btn-primary" href="#/contribute">去提上线</a>
          </div>
        </div>
      </div>
      <div class="text-xs text-3 mt-3">
        共 {{ problems.length }} 道：{{ pubCount }} 道已在题库，{{ privCount }} 道自建未上线。
        新建与编辑请到 <a href="#/contribute" style="color:var(--brand-ink)">投稿中心</a>。
      </div>
    </template>

    <!-- ============ 比赛 ============ -->
    <template v-else-if="tab === 'contests'">
      <div class="notice mb-3">
        <b>个人赛 / 邀请赛不会出现在比赛首页</b>；想让别人在首页看到，需要在比赛页点
        「申请成为公开赛」，由比赛管理员审核通过后才行。
      </div>
      <div v-if="!contests.length" class="card">
        <div class="empty">
          <div class="empty-icon">🏁</div>
          还没有办过比赛，去「比赛」页点「举办比赛」
        </div>
      </div>
      <div v-else class="card">
        <div v-for="c in contests" :key="c.id" class="myc-row">
          <div class="myc-main">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="ct-state" :class="'mc-' + stateOf(c).k">{{ stateOf(c).t }}</span>
              <span class="tag">{{ kindName(c.kind) }}</span>
              <span class="tag">{{ contestRuleName(c.rule) }}</span>
              <span class="tag">{{ c.problem_count }} 题</span>
            </div>
            <a :href="'#/contest/' + c.id" class="myc-title">{{ c.title }}</a>
            <div class="text-xs text-3">
              {{ fmtTime(c.start_at) }} → {{ fmtTime(c.end_at) }}
              <template v-if="c.kind === 'invitational' && c.invite_code">
                · 邀请码 <b class="mono" style="color:var(--brand-ink)">{{ c.invite_code }}</b>
              </template>
            </div>
            <div v-if="c.review === 'rejected' && c.review_note" class="myc-note">
              驳回理由：{{ c.review_note }}
            </div>
          </div>
          <div class="myc-ops">
            <button v-if="c.kind === 'invitational'" class="btn btn-sm" @click="copyInvite(c)">
              复制邀请链接
            </button>
            <a class="btn btn-sm" :href="'#/contest/' + c.id">进入</a>
            <a v-if="!c.on_home" class="btn btn-sm btn-primary" href="#/contests">
              {{ c.review === 'pending' ? '查看审核进度' : '去申请公开赛' }}
            </a>
          </div>
        </div>
      </div>
      <div class="text-xs text-3 mt-3">
        共 {{ contests.length }} 场，其中 {{ homeCount }} 场已上比赛首页。
      </div>
    </template>

    <!-- ============ 题解 ============ -->
    <template v-else>
      <div class="notice mb-3">
        题解需要审核通过后才会出现在题目页。被驳回的可以改稿重新提交，
        改过稿的会重新排队审核。
      </div>
      <div v-if="!solutions.length" class="card">
        <div class="empty">
          <div class="empty-icon">✍️</div>
          还没有写过题解，做完题可以在题目页里写一篇
        </div>
      </div>
      <div v-else class="card">
        <div v-for="s in solutions" :key="s.id" class="myc-row">
          <div class="myc-main">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="ct-state"
                    :class="{ 'st-pending': s.audit === 'pending',
                              'st-approved': s.audit === 'approved',
                              'st-rejected': s.audit === 'rejected' }">{{ s.audit_name }}</span>
              <span v-if="s.pinned" class="sol-pin">置顶</span>
              <span class="tag">{{ s.likes }} 赞</span>
            </div>
            <a :href="'#/solution/' + s.id" class="myc-title">{{ s.title }}</a>
            <div class="text-xs text-3">{{ timeAgo(s.created_at) }}</div>
            <div v-if="s.audit === 'rejected' && s.audit_note" class="myc-note">
              驳回理由：{{ s.audit_note }}
            </div>
          </div>
          <div class="myc-ops">
            <a class="btn btn-sm" :href="'#/solution/' + s.id">查看</a>
          </div>
        </div>
      </div>
      <div class="text-xs text-3 mt-3">
        共 {{ solutions.length }} 篇{{ solPending ? '，' + solPending + ' 篇在等审核' : '' }}。
      </div>
    </template>
  </div>`,
};


/* ===== js/views3.js ===== */
/* ============================================================
   扩展功能页：训练计划 / 收藏夹 / 题单 / 能力面板
   依赖 api.js、components.js、legal.js、views.js、views2.js，必须在 app.js 之前加载
   ============================================================ */

function needLogin() {
  if (!store.user) {
    window.dispatchEvent(new CustomEvent('oj-login'));
    return false;
  }
  return true;
}

/* ---------------------------------------------------------------- 训练 */
const TrainingView = {
  components: { DiffTag, Pager },
  data() {
    return {
      loading: true, plan: null, target: 5,
      poolLoading: false, suggestions: [],
      difficulties: [], tags: [],
      difficulty: '', tag: '', unsolved: true,
      picked: null, pickLoading: false,
      tab: 'today',
      daily: null, dailyLoading: false,
      path: null, pathLoading: false,
      // 收藏/题单快捷操作
      favIds: [], lists: [], showAddList: false, addToListPid: 0,
    };
  },
  async created() {
    this.difficulties = this.diffOrder();
    this.applyTagFromQuery();
    if (!needLogin()) { this.loading = false; return; }
    await Promise.all([this.loadPlan(), this.loadSuggestions(), this.loadDaily(), this.loadPath(), this.loadAux()]);
    this.loading = false;
  },
  methods: {
    async loadPlan() {
      try {
        this.plan = await Api.get('/plan');
        this.target = this.plan.target;
      } catch (e) { toast(e.message || '加载计划失败', 'err'); }
    },
    async loadSuggestions() {
      this.poolLoading = true;
      try {
        const q = new URLSearchParams({ count: '8' });
        if (this.difficulty) q.set('difficulty', this.difficulty);
        if (this.tag) q.set('tag', this.tag);
        if (this.unsolved) q.set('unsolved', '1');
        const d = await Api.get('/plan/suggest?' + q.toString());
        this.suggestions = d.items || [];
      } catch (e) { toast(e.message || '推荐加载失败', 'err'); }
      this.poolLoading = false;
    },
    async loadDaily() {
      this.dailyLoading = true;
      try { this.daily = await Api.get('/plan/daily'); }
      catch (e) { /* 题库为空时不显示每日一题 */ }
      this.dailyLoading = false;
    },
    async loadPath() {
      this.pathLoading = true;
      try { this.path = await Api.get('/plan/path'); }
      catch (e) { toast(e.message || '路线加载失败', 'err'); }
      this.pathLoading = false;
    },
    async loadAux() {
      try { this.favIds = (await Api.get('/favorites/ids')).ids || []; } catch (e) {}
      try { this.lists = (await Api.get('/lists')).items || []; } catch (e) {}
    },
    async saveTarget() {
      try {
        await Api.post('/plan', { target: this.target });
        toast('每日目标已保存');
        await this.loadPlan();
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },
    async randomOne() {
      if (!needLogin()) return;
      this.pickLoading = true;
      try {
        const q = new URLSearchParams();
        if (this.difficulty) q.set('difficulty', this.difficulty);
        if (this.tag) q.set('tag', this.tag);
        if (this.unsolved) q.set('unsolved', '1');
        const d = await Api.get('/plan/random?' + q.toString());
        this.picked = d.problem;
      } catch (e) { toast(e.message || '没有符合条件的题目', 'err'); }
      this.pickLoading = false;
    },
    progress() {
      if (!this.plan) return 0;
      return Math.min(100, Math.round(this.plan.done / Math.max(1, this.plan.target) * 100));
    },
    isFav(pid) { return this.favIds.indexOf(pid) >= 0; },
    async toggleFav(p) {
      try {
        if (this.isFav(p.id)) {
          await Api.del('/favorites/' + p.id);
          this.favIds = this.favIds.filter(x => x !== p.id);
          toast('已取消收藏');
        } else {
          await Api.post('/favorites', { problem_id: p.id });
          this.favIds.push(p.id);
          toast('已收藏，去「我的收藏」查看');
        }
      } catch (e) { toast(e.message || '操作失败', 'err'); }
    },
    openAddList(pid) {
      if (!needLogin()) return;
      this.addToListPid = pid;
      if (!this.lists.length) {
        return toast('还没有题单，先去「我的题单」建一个', 'err');
      }
      this.showAddList = true;
    },
    async addToList(lid) {
      try {
        await Api.post('/lists/' + lid + '/problems', { problem_id: this.addToListPid });
        this.showAddList = false;
        toast('已加入题单');
      } catch (e) { toast(e.message || '加入失败', 'err'); }
    },
    // 能力面板「薄弱标签」跳转过来时预填筛选
    applyTagFromQuery() {
      const m = /[?&]tag=([^&]+)/.exec(location.hash || '');
      if (m) { this.tag = decodeURIComponent(m[1]); this.tab = 'random'; }
    },
  },
  template: `
    <div class="page-head">
      <div><h1>训练计划</h1><p class="text-2">定目标、每日一题、按梯度进阶，刷题不再盲目。</p></div>
    </div>
    <div v-if="loading"><loading></loading></div>
    <div v-else-if="!store.user" class="card card-pad" style="text-align:center;padding:60px 20px">
      <div style="font-size:40px;opacity:.35">🎯</div>
      <h2 style="margin:12px 0 6px">登录后开启训练计划</h2>
      <p class="text-2">会记录你的每日目标、连续打卡，还能每天抽一题、按难度进阶</p>
    </div>
    <template v-else>
      <div class="flex gap-2 mb-3" style="flex-wrap:wrap">
        <button class="chip" :class="{active: tab==='today'}" @click="tab='today'">📅 今日目标</button>
        <button class="chip" :class="{active: tab==='daily'}" @click="tab='daily'">🌟 每日一题</button>
        <button class="chip" :class="{active: tab==='random'}" @click="tab='random'">🎲 随机刷题</button>
        <button class="chip" :class="{active: tab==='path'}" @click="tab='path'">📈 进阶路线</button>
      </div>

      <!-- 今日目标 -->
      <div v-if="tab==='today'" class="grid grid-2">
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">今日目标 · {{ plan && plan.day }}</div></div>
          <template v-if="plan">
            <div class="plan-big"><span class="num">{{ plan.done }}</span><span class="text-3"> / {{ plan.target }} 题</span></div>
            <div class="bar-track" style="height:10px;margin:14px 0 8px">
              <div class="bar-fill" :style="{width: progress() + '%'}"></div>
            </div>
            <div class="flex-between text-2">
              <span>连续打卡 <b class="num">{{ plan.streak }}</b> 天</span>
              <span>完成 {{ progress() }}%</span>
            </div>
            <div class="plan-week">
              <div v-for="d in plan.week" :key="d.day" class="plan-week-cell">
                <div class="plan-week-dot" :class="{on: d.count > 0}"></div>
                <small>{{ d.day.slice(5) }}</small>
              </div>
            </div>
            <div class="flex gap-2 mt-3" style="align-items:center">
              <span class="text-2">每日目标</span>
              <input class="input" style="width:90px" type="number" min="1" max="100" v-model.number="target">
              <button class="btn btn-primary btn-sm" @click="saveTarget">保存</button>
            </div>
          </template>
        </div>
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">最近 7 天</div></div>
          <div v-if="plan && plan.week && plan.week.length" class="bars">
            <div class="bar-row" v-for="d in plan.week" :key="d.day">
              <span class="bar-label">{{ d.day.slice(5) }}</span>
              <div class="bar-track"><div class="bar-fill" :style="{width: Math.min(100, d.count*20) + '%'}"></div></div>
              <span class="bar-val">{{ d.count }}</span>
            </div>
          </div>
          <div v-else class="empty">还没有提交记录，去做一道题吧</div>
        </div>
      </div>

      <!-- 每日一题 -->
      <div v-if="tab==='daily'" class="card card-pad">
        <div class="card-head"><div class="card-title">🌟 每日一题 · {{ daily && daily.day }}</div></div>
        <div v-if="dailyLoading"><loading></loading></div>
        <template v-else-if="daily && daily.problem">
          <p class="text-2 mb-2">每天一道，日期固定、人人同题。做出来就算今日打卡。</p>
          <div class="plan-pick">
            <div class="flex-between" style="flex-wrap:wrap;gap:8px">
              <div class="flex gap-2" style="align-items:center;flex-wrap:wrap">
                <diff-tag :difficulty="daily.problem.difficulty"></diff-tag>
                <a :href="'#/problem/' + daily.problem.id" class="plan-pick-title">{{ daily.problem.title }}</a>
                <span class="tag" v-for="t in daily.problem.tags.slice(0,3)" :key="t">{{ t }}</span>
              </div>
              <span v-if="daily.solved_today" class="chip active">✓ 今日已 AC</span>
            </div>
            <div class="flex gap-2 mt-2">
              <a :href="'#/submit?pid=' + daily.problem.id" class="btn btn-primary btn-sm">去提交</a>
              <a :href="'#/problem/' + daily.problem.id" class="btn btn-ghost btn-sm">看题面</a>
              <button class="btn btn-ghost btn-sm" @click="toggleFav(daily.problem)">
                {{ isFav(daily.problem.id) ? '★ 已收藏' : '☆ 收藏' }}
              </button>
              <button class="btn btn-ghost btn-sm" @click="openAddList(daily.problem.id)">＋ 题单</button>
            </div>
          </div>
        </template>
        <div v-else class="empty">题库暂时没有可推荐的题</div>
      </div>

      <!-- 随机刷题 -->
      <div v-if="tab==='random'" class="grid grid-2">
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">随机来一题</div></div>
          <div class="flex gap-2 mb-2" style="flex-wrap:wrap">
            <select class="input" v-model="difficulty" style="width:auto">
              <option value="">全部难度</option>
              <option v-for="d in difficulties" :key="d" :value="d">{{ d }}</option>
            </select>
            <input class="input" v-model="tag" placeholder="标签（可选）" style="width:160px">
            <label class="flex gap-1" style="align-items:center"><input type="checkbox" v-model="unsolved"> 只挑没做过的</label>
          </div>
          <div class="flex gap-2 mb-2">
            <button class="btn btn-primary" :disabled="pickLoading" @click="randomOne">
              {{ pickLoading ? '抽取中…' : '🎲 随机抽题' }}
            </button>
            <button class="btn btn-ghost" :disabled="poolLoading" @click="loadSuggestions">换一批推荐</button>
          </div>
          <div v-if="picked" class="plan-pick mt-2">
            <div class="flex-between" style="flex-wrap:wrap;gap:8px">
              <div class="flex gap-2" style="align-items:center;flex-wrap:wrap">
                <diff-tag :difficulty="picked.difficulty"></diff-tag>
                <a :href="'#/problem/' + picked.id" class="plan-pick-title">{{ picked.title }}</a>
              </div>
            </div>
            <div class="text-2 mono mt-1">{{ picked.code }} · {{ (picked.tags||[]).join(' / ') || '无标签' }}</div>
            <div class="flex gap-2 mt-2">
              <a :href="'#/submit?pid=' + picked.id" class="btn btn-primary btn-sm">去提交</a>
              <button class="btn btn-ghost btn-sm" @click="toggleFav(picked)">{{ isFav(picked.id) ? '★ 已收藏' : '☆ 收藏' }}</button>
              <button class="btn btn-ghost btn-sm" @click="openAddList(picked.id)">＋ 题单</button>
              <button class="btn btn-ghost btn-sm" @click="randomOne">再抽一题</button>
            </div>
          </div>
        </div>
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">为你推荐</div></div>
          <div v-if="poolLoading" class="text-2">加载中…</div>
          <div v-else-if="!suggestions.length" class="empty">没有符合条件的题目，换个筛选试试</div>
          <div v-for="p in suggestions" :key="p.id" class="plan-sug">
            <div class="flex-between" style="gap:8px">
              <div>
                <a :href="'#/problem/' + p.id" class="plan-sug-title">{{ p.title }}</a>
                <diff-tag :difficulty="p.difficulty"></diff-tag>
                <div class="text-2 mono mt-1" style="font-size:11px">{{ p.code }} · {{ (p.tags||[]).slice(0,3).join('/') }}</div>
              </div>
              <div class="flex gap-1">
                <button class="btn btn-ghost btn-sm" :title="isFav(p.id)?'取消收藏':'收藏'" @click="toggleFav(p)">{{ isFav(p.id) ? '★' : '☆' }}</button>
                <button class="btn btn-ghost btn-sm" title="加入题单" @click="openAddList(p.id)">＋</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 进阶路线 -->
      <div v-if="tab==='path'" class="card card-pad">
        <div class="card-head">
          <div class="card-title">按难度进阶 · 已解决 {{ path && path.solved }} / {{ path && path.total }} 题</div>
        </div>
        <p class="text-2 mb-2">从易到难逐个击破，每档解决过半就可以挑战下一档。</p>
        <div v-if="pathLoading"><loading></loading></div>
        <div v-else-if="path && path.path.length" class="bars" style="gap:16px">
          <div class="bar-row" v-for="x in path.path" :key="x.difficulty" style="grid-template-columns:130px 1fr 90px">
            <span class="bar-label" style="width:auto">{{ x.difficulty }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{width: x.percent + '%'}"></div></div>
            <span class="bar-val">{{ x.solved }}/{{ x.total }}</span>
          </div>
        </div>
        <div v-else class="empty">题库还没有分类难度</div>
        <div class="mt-3" v-if="path">
          <a href="#/ability" class="btn btn-ghost btn-sm">查看我的能力面板 →</a>
        </div>
      </div>

      <!-- 加入题单弹窗 -->
      <modal v-if="showAddList" @close="showAddList=false" title="加入题单">
        <div class="flex column gap-2">
          <div v-for="l in lists" :key="l.id" class="flex-between" style="padding:10px;border:1px solid var(--border);border-radius:8px">
            <span>{{ l.title }} <span class="text-3">({{ l.done }}/{{ l.total }})</span></span>
            <button class="btn btn-primary btn-sm" @click="addToList(l.id)">加入</button>
          </div>
          <a href="#/lists" class="link mt-2">＋ 去「我的题单」新建题单</a>
        </div>
      </modal>
    </template>`,
};

/* ---------------------------------------------------------------- 收藏夹 */
const FavoritesView = {
  components: { DiffTag, Pager },
  data() {
    return { tab: 'problems', loading: true, items: [], total: 0, page: 1, pages: 1 };
  },
  created() {
    if (!needLogin()) { this.loading = false; return; }
    this.load();
  },
  methods: {
    async load(page) {
      this.loading = true;
      this.page = page || 1;
      try {
        const d = await Api.get('/' + (this.tab === 'problems' ? 'favorites' : 'solutions/favorites')
          + '?page=' + this.page + '&size=20');
        this.items = d.items || []; this.total = d.total || 0; this.pages = d.pages || 1;
      } catch (e) { toast(e.message || '加载失败', 'err'); }
      this.loading = false;
    },
    switchTab(t) { this.tab = t; this.load(1); },
    async unpin(id) {
      try {
        await Api.del(this.tab === 'problems' ? '/favorites/' + id : '/solutions/' + id + '/favorite');
        toast('已取消收藏'); this.load(this.page);
      } catch (e) { toast(e.message || '失败', 'err'); }
    },
  },
  template: `
    <div class="page-head"><div><h1>我的收藏</h1><p class="text-2">题目与题解都在这里，随时接着做。</p></div></div>
    <div v-if="!store.user" class="card card-pad" style="text-align:center;padding:60px 20px">请先登录</div>
    <template v-else>
      <div class="flex gap-2 mb-3">
        <button class="chip" :class="{active: tab==='problems'}" @click="switchTab('problems')">收藏题目</button>
        <button class="chip" :class="{active: tab==='solutions'}" @click="switchTab('solutions')">收藏题解</button>
      </div>
      <div v-if="loading"><loading></loading></div>
      <div v-else class="card card-pad">
        <div v-if="!items.length" class="empty">还没有收藏，去题库里点一下 ☆ 吧</div>
        <div v-for="p in items" :key="p.id" class="fav-row">
          <template v-if="tab==='problems'">
            <div class="flex gap-2" style="align-items:center">
              <diff-tag :difficulty="p.difficulty"></diff-tag>
              <a :href="'#/problem/' + p.id" class="fav-title">{{ p.title }}</a>
            </div>
            <div class="text-2 mono">{{ p.code }}</div>
          </template>
          <template v-else>
            <a :href="'#/solution/' + p.id" class="fav-title">{{ p.title }}</a>
            <div class="text-2">题解 · {{ p.problem_title }}</div>
          </template>
          <button class="btn btn-ghost btn-sm" @click="unpin(p.id)">取消收藏</button>
        </div>
        <pager :page="page" :pages="pages" :total="total" :size="20" @go="load"></pager>
      </div>
    </template>`,
};

/* ---------------------------------------------------------------- 题单 */
const ListsView = {
  data() { return { loading: true, lists: [], title: '', desc: '', creating: false }; },
  created() { if (!needLogin()) { this.loading = false; return; } this.load(); },
  methods: {
    async load() {
      try { this.lists = (await Api.get('/lists')).items || []; } catch (e) { toast(e.message || '加载失败', 'err'); }
      this.loading = false;
    },
    async create() {
      if (!this.title.trim()) return toast('给题单起个名字', 'err');
      try {
        await Api.post('/lists', { title: this.title, description: this.desc });
        toast('题单已创建'); this.title = ''; this.desc = ''; this.creating = false; this.load();
      } catch (e) { toast(e.message || '创建失败', 'err'); }
    },
    async remove(id) {
      if (!confirm('确定删除这个题单？题目本身不会受影响。')) return;
      try { await Api.del('/lists/' + id); toast('已删除'); this.load(); } catch (e) { toast(e.message || '失败', 'err'); }
    },
  },
  template: `
    <div class="page-head">
      <div><h1>我的题单</h1><p class="text-2">把题目按专题整理，慢慢刷完。</p></div>
      <button class="btn btn-primary" @click="creating = !creating">＋ 新建题单</button>
    </div>
    <div v-if="creating" class="card card-pad mb-3">
      <div class="flex gap-2 mb-2">
        <input class="input" v-model="title" placeholder="题单标题" maxlength="80">
        <input class="input" v-model="desc" placeholder="一句话说明（可选）" maxlength="500">
      </div>
      <button class="btn btn-primary" @click="create">创建</button>
      <button class="btn btn-ghost" @click="creating=false">取消</button>
    </div>
    <div v-if="!store.user" class="card card-pad" style="text-align:center;padding:60px 20px">请先登录</div>
    <div v-else-if="loading"><loading></loading></div>
    <div v-else-if="!lists.length" class="card card-pad empty">还没有题单，点右上角新建一个</div>
    <div v-else class="grid grid-3">
      <div v-for="l in lists" :key="l.id" class="card card-pad card-hover">
        <div class="card-head"><div class="card-title">{{ l.title }}</div></div>
        <p class="text-2">{{ l.description || '暂无说明' }}</p>
        <div class="bar-track" style="height:8px;margin:12px 0 6px">
          <div class="bar-fill" :style="{width: (l.total ? Math.round(l.done/l.total*100) : 0) + '%'}"></div>
        </div>
        <div class="flex-between text-2"><span>{{ l.done }} / {{ l.total }} 已完成</span>
          <a :href="'#/list/' + l.id" class="link">打开 →</a></div>
        <button class="btn btn-ghost btn-sm mt-2" @click="remove(l.id)">删除</button>
      </div>
    </div>`,
};

const ListDetailView = {
  components: { DiffTag },
  props: { id: [String, Number] },
  data() {
    return { loading: true, list: null, q: '', found: [], status: 'todo', busy: false };
  },
  created() { if (!needLogin()) { this.loading = false; return; } this.load(); },
  methods: {
    async load() {
      try { this.list = await Api.get('/lists/' + this.id); } catch (e) { toast(e.message || '加载失败', 'err'); }
      this.loading = false;
    },
    async search() {
      if (!this.q.trim()) { this.found = []; return; }
      try {
        const d = await Api.get('/problems?q=' + encodeURIComponent(this.q) + '&size=8');
        this.found = d.items || [];
      } catch (e) { toast(e.message || '搜索失败', 'err'); }
    },
    async add(p) {
      try {
        await Api.post('/lists/' + this.id + '/problems', { problem_id: p.id });
        toast('已加入题单'); this.q = ''; this.found = []; this.load();
      } catch (e) { toast(e.message || '失败', 'err'); }
    },
    async setStatus(item, s) {
      try {
        await Api.put('/lists/' + this.id + '/problems/' + item.id, { status: s });
        item.item_status = s; toast('进度已更新');
      } catch (e) { toast(e.message || '失败', 'err'); }
    },
    async remove(item) {
      try { await Api.del('/lists/' + this.id + '/problems/' + item.id); toast('已移出题单'); this.load(); }
      catch (e) { toast(e.message || '失败', 'err'); }
    },
  },
  template: `
    <div class="page-head">
      <div><h1>{{ list ? list.title : '题单' }}</h1><p class="text-2">{{ list ? list.description : '' }}</p></div>
      <a href="#/lists" class="btn btn-ghost">← 返回题单</a>
    </div>
    <div v-if="loading"><loading></loading></div>
    <template v-else-if="list">
      <div class="card card-pad mb-3">
        <div class="flex gap-2">
          <input class="input" v-model="q" placeholder="搜索题号或标题，加入题单" @keyup.enter="search">
          <button class="btn btn-primary" @click="search">搜索</button>
        </div>
        <div v-if="found.length" class="list-find mt-2">
          <div v-for="p in found" :key="p.id" class="flex-between">
            <span>{{ p.title }} <diff-tag :difficulty="p.difficulty"></diff-tag></span>
            <button class="btn btn-ghost btn-sm" @click="add(p)">加入</button>
          </div>
        </div>
      </div>
      <div class="card card-pad">
        <div v-if="!list.items.length" class="empty">题单还是空的，先搜几道题加进来</div>
        <div v-for="p in list.items" :key="p.id" class="fav-row">
          <div class="flex gap-2" style="align-items:center;flex-wrap:wrap">
            <select class="input" style="width:auto" :value="p.item_status" @change="setStatus(p, $event.target.value)">
              <option value="todo">待做</option><option value="doing">在做</option><option value="done">完成</option>
            </select>
            <a :href="'#/problem/' + p.id" class="fav-title">{{ p.title }}</a>
            <diff-tag :difficulty="p.difficulty"></diff-tag>
          </div>
          <span class="text-2 mono">{{ p.code }}</span>
          <button class="btn btn-ghost btn-sm" @click="remove(p)">移出</button>
        </div>
      </div>
    </template>`,
};

/* ---------------------------------------------------------------- 能力面板 */
const AbilityView = {
  components: { Heatmap },
  data() { return { loading: true, d: null, uid: null }; },
  created() {
    if (!needLogin()) { this.loading = false; return; }
    this.uid = store.user && store.user.id;
    this.load();
  },
  methods: {
    async load() {
      try { this.d = await Api.get('/stats/ability'); }
      catch (e) { toast(e.message || '加载失败', 'err'); }
      this.loading = false;
    },
    maxDiff() { return Math.max(1, ...this.d.difficulty.map(x => x.attempted || 0)); },
    trainTag(tag) {
      location.hash = '#/training?tag=' + encodeURIComponent(tag);
    },
  },
  template: `
    <div class="page-head">
      <div><h1>能力面板</h1><p class="text-2">做题不是盲刷，看看你强在哪、卡在哪。</p></div>
      <a href="#/stats/weak" class="btn btn-ghost">📕 我的错题本</a>
    </div>
    <div v-if="!store.user" class="card card-pad" style="text-align:center;padding:60px 20px">请先登录</div>
    <div v-else-if="loading"><loading></loading></div>
    <template v-else-if="d">
      <!-- Rating 卡 -->
      <div class="card card-pad mb-3" style="background:linear-gradient(120deg,var(--bg-2),var(--bg-1))">
        <div class="flex-between" style="flex-wrap:wrap;gap:12px">
          <div>
            <div class="text-2">练习折算 Rating</div>
            <div style="font-size:30px;font-weight:800;color:var(--brand)">{{ d.rank }}</div>
            <div class="text-2 mt-1">已解决 <b class="num">{{ d.solved }}</b> 题 · 提交 {{ d.submissions }} 次 · 通过率 {{ d.pass_rate }}%</div>
          </div>
          <a href="#/rank" class="btn btn-sm">查看 Rating & YM →</a>
        </div>
      </div>
      <div class="grid grid-4 mb-3">
        <div class="card card-pad stat-card"><div class="text-2">已解决</div><div class="num big">{{ d.solved }}</div></div>
        <div class="card card-pad stat-card"><div class="text-2">尝试过</div><div class="num big">{{ d.attempted }}</div></div>
        <div class="card card-pad stat-card"><div class="text-2">提交数</div><div class="num big">{{ d.submissions }}</div></div>
        <div class="card card-pad stat-card"><div class="text-2">通过率</div><div class="num big">{{ d.pass_rate }}%</div></div>
      </div>
      <div class="grid grid-2">
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">难度分布（已解决 / 尝试）</div></div>
          <div class="bars">
            <div class="bar-row" v-for="x in d.difficulty" :key="x.name">
              <span class="bar-label" style="width:auto">{{ x.name }}</span>
              <div class="bar-track"><div class="bar-fill" :style="{width: Math.round(x.attempted / maxDiff() * 100) + '%'}"></div></div>
              <span class="bar-val">{{ x.solved }}/{{ x.attempted }}</span>
            </div>
          </div>
        </div>
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">擅长 / 薄弱标签</div></div>
          <div class="text-2 mb-1">擅长（点击去刷题）</div>
          <div class="flex gap-1" style="flex-wrap:wrap">
            <button class="chip" v-for="t in d.strong_tags" :key="t.tag" @click="trainTag(t.tag)">{{ t.tag }} ×{{ t.count }}</button>
            <span v-if="!d.strong_tags.length" class="text-3">多做几题就有数据了</span>
          </div>
          <div class="text-2 mb-1 mt-3">薄弱（按错题次数，点击针对练习）</div>
          <div class="flex gap-1" style="flex-wrap:wrap">
            <button class="chip" v-for="t in d.weak_tags" :key="t.tag" @click="trainTag(t.tag)">{{ t.tag }} ×{{ t.count }}</button>
            <span v-if="!d.weak_tags.length" class="text-3">暂时没有明显薄弱点</span>
          </div>
          <div class="mt-3">
            <a href="#/stats/weak" class="link">查看完整错题本 →</a>
          </div>
        </div>
      </div>
      <div class="card card-pad mt-3">
        <div class="card-head"><div class="card-title">提交热力图</div></div>
        <heatmap :items="d.heatmap"></heatmap>
      </div>
    </template>`,
};

/* ---------------------------------------------------------------- 错题本 */
const WeakBookView = {
  components: { DiffTag, Pager },
  data() {
    return { loading: true, items: [], total: 0, page: 1, pages: 1, making: false };
  },
  created() { if (!needLogin()) { this.loading = false; return; } this.load(1); },
  methods: {
    async load(page) {
      this.loading = true;
      this.page = page || 1;
      try {
        const d = await Api.get('/stats/weak-problems?page=' + this.page + '&size=20');
        this.items = d.items || []; this.total = d.total || 0; this.pages = d.pages || 1;
      } catch (e) { toast(e.message || '加载失败', 'err'); }
      this.loading = false;
    },
    async makeList() {
      if (!this.total) return;
      if (!confirm('把错题（错得最多的优先）自动生成一个题单，开始复习？')) return;
      this.making = true;
      try {
        const d = await Api.post('/stats/weak-problems/to-list', { title: '错题复习', limit: 30 });
        toast('已生成复习题单（' + d.count + ' 题）');
        location.hash = '#/list/' + d.id;
      } catch (e) { toast(e.message || '生成失败', 'err'); }
      this.making = false;
    },
  },
  template: `
    <div class="page-head">
      <div><h1>📕 我的错题本</h1><p class="text-2">按做错次数排序，先啃最顽固的那几题。</p></div>
      <button class="btn btn-primary" :disabled="making || !total" @click="makeList">{{ making ? '生成中…' : '＋ 一键生成复习题单' }}</button>
    </div>
    <div v-if="!store.user" class="card card-pad" style="text-align:center;padding:60px 20px">请先登录</div>
    <div v-else-if="loading"><loading></loading></div>
    <div v-else class="card card-pad">
      <div class="text-2 mb-2">共 {{ total }} 道错题</div>
      <div v-if="!items.length" class="empty">还没有错题，保持住！</div>
      <div v-for="p in items" :key="p.id" class="fav-row">
        <div class="flex gap-2" style="align-items:center;flex-wrap:wrap">
          <diff-tag :difficulty="p.difficulty"></diff-tag>
          <a :href="'#/problem/' + p.id" class="fav-title">{{ p.title }}</a>
          <span class="chip">错 {{ p.wrong_count }} 次</span>
        </div>
        <div class="text-2 mono">{{ p.code }} · {{ (p.tags||[]).slice(0,3).join('/') }}</div>
        <a :href="'#/submit?pid=' + p.id" class="btn btn-ghost btn-sm">重做</a>
      </div>
      <pager :page="page" :pages="pages" :total="total" :size="20" @go="load"></pager>
    </div>`,
};

/* ===== js/views4.js ===== */
/* ============================================================
   Rating 与 YM 值体系（取代旧段位）
   - RankView：个人 Rating / YM 构成 / 名字颜色档位 / Rating 榜 / 变动流水
   ============================================================ */

const RankView = {
  data() {
    return { loading: true, me: null, ym: null, board: null, rules: null, tab: 'rating', err: '' };
  },
  created() { this.load(); },
  methods: {
    fmtTime,
    async load() {
      this.loading = true;
      const jobs = [
        Api.get('/rating/rules').then(d => { this.rules = d; }).catch(() => {}),
        Api.get('/rating/leaderboard?limit=30').then(d => { this.board = d; }).catch(e => { this.err = e.message; }),
      ];
      if (store.user) {
        jobs.push(Api.get('/rating/me').then(d => { this.me = d; }).catch(() => {}));
        jobs.push(Api.get('/ym/me').then(d => { this.ym = d; }).catch(() => {}));
      }
      await Promise.all(jobs);
      this.loading = false;
    },
    colorCls(key) { return 'n-' + (key || 'gray'); },
  },
  template: `
    <div class="page-head">
      <div>
        <h1>Rating & YM</h1>
        <p class="text-2">Rating 由比赛等级分与真实练习共同推动，直接决定名字颜色；YM 值由多种成长因素综合而成。</p>
      </div>
      <a href="#/invest" class="btn btn-ghost btn-sm">去投资 →</a>
    </div>

    <div v-if="loading"><loading></loading></div>
    <template v-else>
      <div v-if="err" class="notice notice-warn">{{ err }}</div>

      <!-- 我的 Rating + YM -->
      <div v-if="me" class="grid grid-2 gap-3 mb-3">
        <div class="card card-pad">
          <div class="flex-between">
            <div>
              <div class="text-2 mb-1">我的 Rating</div>
              <div class="num big" :class="colorCls(me.tier.color)">{{ me.rating }}</div>
              <div class="mt-1">
                <span class="chip" :class="colorCls(me.tier.color)">{{ me.tier.color_name }} · {{ me.tier.title }}</span>
                <span class="text-3 ml-2">全站第 <b>{{ me.position }}</b> / {{ me.total }} 名</span>
              </div>
            </div>
            <div style="font-size:46px;opacity:.25">🏅</div>
          </div>
        </div>
        <div class="card card-pad">
          <div class="flex-between">
            <div>
              <div class="text-2 mb-1">我的 YM 值</div>
              <div class="num big" style="color:var(--brand)">{{ ym ? ym.total : 0 }}</div>
              <div class="mt-1 text-3">可用余额 <b>{{ ym ? ym.cash : 0 }}</b> · 投资持仓 <b>{{ ym ? ym.holding : 0 }}</b></div>
            </div>
            <a href="#/invest" class="btn btn-sm">投资市场 →</a>
          </div>
        </div>
      </div>
      <div v-else-if="!store.user" class="card card-pad rank-login-hint">
        <div style="font-size:34px;opacity:.35">🏅</div>
        <div>
          <h3 style="margin:0 0 4px">登录后查看你的 Rating 与 YM 值</h3>
          <p class="text-2" style="margin:0">比赛等级分、真实 AC 练习、签到、成就、题解与投资都会影响你的成长。</p>
        </div>
        <button class="btn btn-primary" @click="$root.openAuth('login')">登录 / 注册</button>
      </div>

      <!-- YM 构成 + Rating 变动 -->
      <div v-if="ym" class="card card-pad mb-3">
        <div class="card-head"><div class="card-title">YM 值构成（多因素）</div></div>
        <div class="rank-breakdown">
          <div class="rank-bd-row" v-for="f in ym.factors" :key="f.key">
            <span class="rank-bd-name">{{ f.name }}</span>
            <span class="text-3">{{ f.detail }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{width: (ym.total ? Math.max(2, Math.round(f.value / ym.total * 100)) : 0) + '%'}"></div></div>
            <span class="text-2" style="text-align:right">+{{ f.value }}</span>
          </div>
        </div>
      </div>

      <div v-if="me && me.history && me.history.length" class="card card-pad mb-3">
        <div class="card-head"><div class="card-title">Rating 变动记录</div></div>
        <div class="jg-list">
          <div v-for="h in me.history.slice(0, 12)" :key="h.id" class="jg-row">
            <span class="chip" :class="h.delta >= 0 ? 'tg-green' : 'tg-red'">{{ h.delta >= 0 ? '+' : '' }}{{ h.delta }}</span>
            <div class="jg-main">
              <div class="jg-line">{{ h.reason || 'Rating 调整' }} <span class="text-3">→ {{ h.new_rating }}</span></div>
              <div class="jg-meta">{{ fmtTime(h.created_at) }}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 名字颜色档位与榜单 -->
      <div class="card card-pad mb-3">
        <div class="card-head"><div class="card-title">Rating 与名字颜色</div></div>
        <div class="rank-tier-scale">
          <div v-for="t in (rules ? rules.tiers : [])" :key="t.floor" class="rank-scale-item">
            <span class="tg-dot" :class="colorCls(t.color)"></span>
            <span :class="colorCls(t.color)" style="font-weight:700">{{ t.color_name }} · {{ t.title }}</span>
            <span class="text-3">Rating ≥ {{ t.floor }}</span>
          </div>
        </div>
        <p class="text-2 mt-2">{{ rules ? rules.note : '' }}</p>
      </div>

      <div class="card card-pad">
        <div class="card-head">
          <div class="card-title">Rating 排行榜</div>
          <span class="text-3">{{ board ? board.total : 0 }} 人上榜</span>
        </div>
        <div v-if="!board || !board.items.length" class="empty">还没有人上榜，去做题或参加比赛吧</div>
        <div v-else class="rank-list">
          <a v-for="it in board.items" :key="it.user_id" :href="'#/user/' + it.user_id"
             class="rank-row" :class="{ me: me && it.user_id === me.user_id }">
            <span class="rank-pos" :class="'pos-' + (it.position <= 3 ? it.position : 'n')">{{ it.position }}</span>
            <avatar :name="it.nickname || it.username" size="sm" :src="it.avatar"></avatar>
            <span class="rank-name" :class="colorCls(it.color)">{{ it.nickname || it.username }}</span>
            <span class="chip" :class="colorCls(it.tier.color)">{{ it.tier.title }}</span>
            <span class="rank-solved text-3">YM {{ it.ym }}</span>
            <span class="rank-score num">{{ it.rating }}</span>
          </a>
        </div>
      </div>
    </template>`,
};

/* ============================================================
   陶片放逐（JudgementView）：管理操作公示栏
   —— 所有记录混排，只展示最近 50 条，公开只读、不分类、不分页。
   ============================================================ */
const JudgementView = {
  data() { return { items: [], loading: true }; },
  async created() { await this.load(); },
  methods: {
    fmtTime,
    async load() {
      this.loading = true;
      try {
        const d = await Api.get('/judgement');
        this.items = d.items || [];
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">陶片放逐</h1>
        <p class="page-sub">最近 50 条管理记录</p>
      </div>
    </div>
    <div class="card">
      <div v-if="loading" class="empty">加载中…</div>
      <div v-else-if="!items.length" class="empty">暂无记录</div>
      <div v-else class="jg-list">
        <div v-for="r in items" :key="r.id" class="jg-row">
          <div class="jg-main">
            <div class="jg-line">
              <a :href="r.target_id ? '#/user/' + r.target_id : '#'" class="jg-target">{{ r.target_name || '—' }}</a>
              <span class="jg-action">{{ r.action }}</span>
            </div>
            <div class="jg-detail" v-if="r.detail">{{ r.detail }}</div>
            <div class="jg-meta">
              <span>{{ r.actor_name || '系统' }}</span>
              <span>·</span>
              <span>{{ fmtTime(r.created_at) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>`,
};

/* ===== js/views5.js ===== */
/* ============================================================
   洛谷式社区扩展：自定义标签广场、管理组名单、偏好设置、签到与成就、
   题目标签提名/投票面板
   ============================================================ */

const TG_COLORS = {
  blue: '蓝', green: '绿', orange: '橙', red: '红',
  purple: '紫', cyan: '青', gold: '金', gray: '灰',
};
const TG_CATEGORIES = ['算法', '数据结构', '数学', '图论', '字符串', '搜索', '题型', '其他'];

const TagPill = {
  props: { name: String, color: { type: String, default: 'blue' }, count: [Number, String], active: Boolean },
  template: `<span class="tg-pill" :class="['tg-' + (color || 'blue'), active ? 'on' : '']">
    <i class="tg-dot"></i>{{ name }}<em v-if="count !== undefined && count !== null">{{ count }}</em>
  </span>`,
};

/* ------------------------------------------------------------ 标签广场 */
const TagsView = {
  components: { TagPill, Pager },
  data() {
    return {
      loading: true, items: [], total: 0, page: 1, pages: 1,
      q: '', category: '', sort: 'hot', tab: 'all', showCreate: false,
      categories: TG_CATEGORIES.slice(), colors: Object.keys(TG_COLORS),
      tgColors: TG_COLORS,
      canManage: false, creating: false,
      form: { name: '', category: '算法', color: 'blue', intro: '', aliases: '' },
      pendingTags: [], pendingLinks: [],
    };
  },
  created() { this.load(); },
  methods: {
    async load() {
      this.loading = true;
      const p = new URLSearchParams({ page: this.page, sort: this.sort });
      if (this.q) p.set('q', this.q);
      if (this.category) p.set('category', this.category);
      if (this.tab === 'followed') p.set('followed', '1');
      if (this.tab === 'manage') p.set('status', 'pending');
      try {
        const d = await Api.get('/tags?' + p.toString());
        this.items = d.items || [];
        this.total = d.total || 0;
        this.page = d.page || 1;
        this.pages = d.pages || 1;
        this.canManage = !!d.can_manage;
        if (d.categories) this.categories = d.categories;
        if (this.tab === 'manage') await this.loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async loadAdmin() {
      try {
        const d = await Api.get('/admin/tags');
        this.pendingTags = d.pending_tags || [];
        this.pendingLinks = d.pending_links || [];
      } catch (e) { /* 没权限时接口会 403，不打断普通浏览 */ }
    },
    setTab(t) { this.tab = t; this.page = 1; this.load(); },
    onSearch() { clearTimeout(this._t); this._t = setTimeout(() => { this.page = 1; this.load(); }, 280); },
    go(p) { this.page = p; this.load(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    async toggleFollow(t) {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        if (t.followed) {
          await Api.del('/tags/' + t.id + '/follow');
          t.followed = false; t.follow_count = Math.max(0, (t.follow_count || 0) - 1);
        } else {
          await Api.post('/tags/' + t.id + '/follow');
          t.followed = true; t.follow_count = (t.follow_count || 0) + 1;
        }
        if (this.tab === 'followed') this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
    async createTag() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      if (!this.form.name.trim()) return toast('请填写标签名称', 'err');
      this.creating = true;
      try {
        const d = await Api.post('/tags', this.form);
        toast('自定义标签「' + d.tag.name + '」已创建', 'ok');
        this.form = { name: '', category: '算法', color: 'blue', intro: '', aliases: '' };
        this.tab = 'all'; this.page = 1;
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.creating = false;
    },
    async reviewTag(tid, action) {
      try {
        await Api.post('/tags/' + tid + '/review', { action });
        toast(action === 'approve' ? '已通过' : '已驳回', 'ok');
        this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
    async reviewLink(pid, tid, action) {
      try {
        await Api.post('/problems/' + pid + '/tags/' + tid + '/review', { action });
        toast(action === 'approve' ? '已通过题目标签' : '已驳回提名', 'ok');
        this.loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">标签广场</h1>
        <p class="page-sub">全部标签均可自定义创建 · 给题目提名标签、投票或关注，打造属于自己的刷题路线</p>
      </div>
      <div class="flex gap-2" v-if="store.user">
        <button class="btn btn-primary" @click="showCreate = !showCreate">＋ 新建标签</button>
      </div>
    </div>

    <!-- 新建自定义标签：默认折叠，点开才填写 -->
    <details class="card tg-intro" :open="showCreate" v-if="store.user">
      <summary class="tg-summary">自定义一个新标签 <span class="text-3">（点开填写）</span></summary>
      <div class="tg-create">
        <div class="flex gap-2 wrap">
          <input class="input" style="flex:1;min-width:180px" v-model="form.name"
                 maxlength="16" placeholder="标签名，如：单调栈、博弈论、我的弱项">
          <select class="input" style="width:auto" v-model="form.category">
            <option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
          </select>
          <select class="input" style="width:auto" v-model="form.color">
            <option v-for="(label, k) in tgColors" :key="k" :value="k">{{ label }}色</option>
          </select>
        </div>
        <div class="flex gap-2 mt-2 wrap">
          <input class="input" style="flex:2;min-width:220px" v-model="form.intro" maxlength="160"
                 placeholder="一句话介绍这个标签（选填）">
          <input class="input" style="flex:1;min-width:140px" v-model="form.aliases" maxlength="120"
                 placeholder="别名，逗号分隔（选填）">
          <button class="btn btn-primary" :disabled="creating" @click="createTag">
            {{ creating ? '创建中…' : '创建标签' }}</button>
        </div>
        <p class="text-xs text-3 mt-2" style="margin-bottom:0">
          标签建好后即可在任意题目页点「+ 标签」提名；违规标签由管理员编辑或删除并公示在陶片放逐。
        </p>
      </div>
    </details>

    <div class="card tg-toolbar">
      <div class="tg-tabs">
        <button class="tg-tab" :class="{ on: tab === 'all' }" @click="setTab('all')">全部标签</button>
        <button class="tg-tab" v-if="store.user" :class="{ on: tab === 'followed' }"
                @click="setTab('followed')">我的关注</button>
        <button class="tg-tab" v-if="canManage" :class="{ on: tab === 'manage' }"
                @click="setTab('manage')">标签管理</button>
      </div>
      <div class="flex gap-2 wrap">
        <input class="input tg-search" v-model="q" @input="onSearch" placeholder="搜索标签名或简介…">
        <select class="input" style="width:auto" v-model="sort" @change="page=1;load()">
          <option value="hot">按题目数</option>
          <option value="follow">按关注数</option>
          <option value="new">最新创建</option>
          <option value="name">按名称</option>
        </select>
      </div>
    </div>

    <div class="card tg-cats">
      <span class="text-xs text-3" style="font-weight:650">分类</span>
      <span class="chip" :class="{ active: !category }" @click="category='';page=1;load()">全部</span>
      <span v-for="c in categories" :key="c" class="chip" :class="{ active: category === c }"
            @click="category=c;page=1;load()">{{ c }}</span>
    </div>

    <!-- 标签管理台：待审标签与待审提名 -->
    <template v-if="tab === 'manage'">
      <div class="card card-pad mb-3">
        <div class="card-title mb-2">待审标签 <span class="text-3">（{{ pendingTags.length }}）</span></div>
        <div v-if="!pendingTags.length" class="empty">没有待审标签</div>
        <div v-else class="tg-manage-row" v-for="t in pendingTags" :key="t.id">
          <tag-pill :name="t.name" :color="t.color"></tag-pill>
          <span class="text-3 text-xs">{{ t.category }} · 由 {{ t.created_by_name || '成员' }} 创建</span>
          <span style="margin-left:auto" class="flex gap-2">
            <button class="btn btn-sm btn-primary" @click="reviewTag(t.id,'approve')">通过</button>
            <button class="btn btn-sm" @click="reviewTag(t.id,'reject')">驳回</button>
          </span>
        </div>
      </div>
      <div class="card card-pad">
        <div class="card-title mb-2">待审题目标签 <span class="text-3">（{{ pendingLinks.length }}）</span></div>
        <div v-if="!pendingLinks.length" class="empty">没有待审的题目标签提名</div>
        <div v-else class="tg-manage-row" v-for="l in pendingLinks" :key="l.problem_id + '-' + l.tag_id">
          <a :href="'#/problem/' + l.problem_id" class="link">{{ l.problem_code }} {{ l.problem_title }}</a>
          <tag-pill :name="l.tag_name" :color="l.color"></tag-pill>
          <span class="text-3 text-xs">{{ l.proposer_name || '成员' }} 提名 · {{ l.votes }} 票</span>
          <span style="margin-left:auto" class="flex gap-2">
            <button class="btn btn-sm btn-primary" @click="reviewLink(l.problem_id,l.tag_id,'approve')">通过</button>
            <button class="btn btn-sm" @click="reviewLink(l.problem_id,l.tag_id,'reject')">驳回</button>
          </span>
        </div>
      </div>
    </template>

    <div v-else class="card">
      <div class="card-head">
        <div class="card-title">标签列表 <span class="text-3" style="font-size:12px;font-weight:500">共 {{ total }} 个</span></div>
      </div>
      <div v-if="loading" class="empty">加载中…</div>
      <div v-else-if="!items.length" class="empty">
        {{ tab === 'followed' ? '还没有关注任何标签，去「全部标签」挑几个吧' : '没有符合条件的标签' }}
      </div>
      <div v-else class="tg-grid">
        <div v-for="t in items" :key="t.id" class="tg-card">
          <div class="tg-card-top">
            <a :href="'#/tag/' + t.id" class="tg-card-name">
              <tag-pill :name="t.name" :color="t.color"></tag-pill>
            </a>
            <button class="tg-follow" :class="{ on: t.followed }" :title="t.followed ? '取消关注' : '关注标签'"
                    @click="toggleFollow(t)">{{ t.followed ? '★ 已关注' : '☆ 关注' }}</button>
          </div>
          <div class="tg-card-intro">{{ t.intro || '还没有简介，点进标签页看看相关题目吧' }}</div>
          <div class="tg-card-meta">
            <span class="chip">{{ t.category }}</span>
            <span class="text-3 text-xs">{{ t.problem_count || 0 }} 题 · {{ t.follow_count || 0 }} 人关注</span>
          </div>
        </div>
      </div>
      <pager :page="page" :pages="pages" :total="total" :size="30" @go="go"></pager>
    </div>
  </div>`,
};

/* ------------------------------------------------------------ 标签详情 */
const TagDetailView = {
  components: { TagPill, DiffTag, Pager },
  props: { id: [String, Number] },
  data() { return { loading: true, tag: null, items: [], total: 0, page: 1, pages: 1, related: [] }; },
  created() { this.load(); },
  methods: {
    async load() {
      this.loading = true;
      try {
        const d = await Api.get('/tag/' + this.id + '?page=' + this.page);
        this.tag = d.tag; this.items = d.items || [];
        this.total = d.total || 0; this.pages = d.pages || 1; this.related = d.related || [];
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async toggleFollow() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        if (this.tag.followed) await Api.del('/tags/' + this.tag.id + '/follow');
        else await Api.post('/tags/' + this.tag.id + '/follow');
        this.tag.followed = !this.tag.followed;
        this.tag.follow_count = Math.max(0, (this.tag.follow_count || 0) + (this.tag.followed ? 1 : -1));
      } catch (e) { toast(e.message, 'err'); }
    },
    go(p) { this.page = p; this.load(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  },
  template: `
  <div v-if="loading"><loading></loading></div>
  <div v-else-if="tag">
    <div class="page-head">
      <div>
        <a href="#/tags" class="text-xs text-3 link">← 返回标签广场</a>
        <div class="flex items-center gap-2 mt-1">
          <tag-pill :name="tag.name" :color="tag.color"></tag-pill>
          <span class="chip">{{ tag.category }}</span>
        </div>
        <p class="page-sub">{{ tag.intro || '这个标签下收纳了相关题目' }}</p>
      </div>
      <button class="btn" :class="tag.followed ? 'btn-primary' : ''" @click="toggleFollow">
        {{ tag.followed ? '★ 已关注' : '☆ 关注标签' }}</button>
    </div>
    <div class="grid gap-3 mb-3" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="card card-pad center"><div class="num big">{{ tag.problem_count || 0 }}</div><div class="text-xs text-3">相关题目</div></div>
      <div class="card card-pad center"><div class="num big">{{ tag.follow_count || 0 }}</div><div class="text-xs text-3">关注人数</div></div>
      <div class="card card-pad center"><div class="num big">{{ tag.created_by_name || '系统' }}</div><div class="text-xs text-3">创建者</div></div>
    </div>
    <div v-if="related.length" class="card card-pad mb-3">
      <div class="card-title mb-2">相关标签</div>
      <div class="flex gap-2 wrap">
        <a v-for="r in related" :key="r.id" :href="'#/tag/' + r.id">
          <tag-pill :name="r.name" :color="r.color" :count="r.c"></tag-pill>
        </a>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">标签下的题目 <span class="text-3" style="font-size:12px">共 {{ total }} 道</span></div></div>
      <div v-if="!items.length" class="empty">还没有题目带这个标签，去题目页提名一道吧</div>
      <div v-else class="table-wrap">
        <table class="tbl">
          <thead><tr><th>编号</th><th>题目</th><th>难度</th><th>标签</th><th class="right">通过率</th></tr></thead>
          <tbody>
            <tr v-for="p in items" :key="p.id">
              <td class="mono text-3">{{ p.code }}</td>
              <td><a :href="'#/problem/' + p.id" style="font-weight:600">{{ p.title }}</a>
                <span v-if="p.solved" style="color:var(--ok);margin-left:6px">✓</span></td>
              <td><diff-tag :difficulty="p.difficulty"></diff-tag></td>
              <td><span v-for="t in p.tags.slice(0,4)" :key="t" class="tag" style="margin-right:4px">{{ t }}</span></td>
              <td class="right num">{{ p.pass_rate }}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <pager :page="page" :pages="pages" :total="total" :size="20" @go="go"></pager>
    </div>
  </div>
  <div v-else class="card"><div class="empty">标签不存在</div></div>`,
};

/* ------------------------------------------------------------ 管理组名单 */
const StaffView = {
  data() { return { loading: true, groups: [], total: 0, permissionGroups: [] }; },
  async created() {
    try {
      const d = await Api.get('/staff');
      this.groups = d.groups || [];
      this.total = d.total || 0;
      this.permissionGroups = d.permission_groups || [];
    } catch (e) { toast(e.message, 'err'); }
    this.loading = false;
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">管理组名单</h1>
        <p class="page-sub">公开透明的岗位分工 · 所有权限变更同步公示在陶片放逐，接受社区监督</p>
      </div>
      <div class="flex gap-2">
        <a href="#/judgement" class="btn">陶片放逐</a>
        <a href="#/tickets" class="btn btn-primary">申请加入 / 反馈</a>
      </div>
    </div>

    <details class="card st-intro">
      <summary class="tg-summary">关于管理组与权限分工 <span class="text-3">（点开查看）</span></summary>
      <div class="jg-intro-body">
        <p>管理组按职责分为站长、大管理、题目 / 比赛 / 题解 / 用户管理员与版主。每个岗位只拥有完成本职所需的权限点，
        遵循「最小权限」原则：例如题目管理员管题库，碰不到成员资料与比赛；版主管社区内容，改不了题面。</p>
        <p>名单由系统根据当前成员角色实时生成，<b>不是静态快照</b>。任何任命、解职、封禁与权限调整都会留痕在
        <a href="#/judgement" class="link">陶片放逐</a>。有意参与社区建设可在工单中提交申请。</p>
      </div>
    </details>

    <div v-if="loading" class="empty">加载中…</div>
    <div v-else>
      <div class="card card-pad mb-3 flex items-center gap-3">
        <span class="st-total num">{{ total }}</span>
        <div><div style="font-weight:700">位管理组成员在岗</div>
          <div class="text-xs text-3">按岗位职责分组，点击「查看权限」可展开该岗位的完整权限点</div></div>
      </div>
      <div v-for="g in groups" :key="g.key" class="card card-pad mb-3 st-group">
        <div class="st-group-head">
          <div>
            <div class="flex items-center gap-2">
              <span class="role-tag" :class="'rt-' + g.key">{{ g.name }}</span>
              <span class="text-xs text-3">等级 {{ g.level }}</span>
            </div>
            <p class="st-desc">{{ g.desc }}</p>
          </div>
          <details class="st-perms">
            <summary>查看权限（{{ g.perms.length }}）</summary>
            <div class="st-perms-list">
              <span v-for="p in g.perms" :key="p.key" class="chip">{{ p.name }}</span>
            </div>
          </details>
        </div>
        <div v-if="!g.members.length" class="empty st-empty">暂未任命</div>
        <div v-else class="st-members">
          <a v-for="m in g.members" :key="m.id" :href="'#/user/' + m.id" class="st-member">
            <avatar :name="m.nickname || m.username" size="sm" :src="m.avatar"></avatar>
            <div style="min-width:0">
              <div class="st-mname" :class="nameClass(m.role)">{{ m.nickname || m.username }}</div>
              <div class="text-xs text-3">@{{ m.username }} · Rating {{ m.rating }}</div>
            </div>
            <span v-if="m.tag" class="tag">{{ m.tag }}</span>
          </a>
        </div>
      </div>
    </div>
  </div>`,
};

/* ------------------------------------------------------------ 偏好设置 */
const PREF_DEFAULTS = {
  theme: 'light', font_size: 14, rail_open: false, page_size: 50,
  default_sort: 'code', default_lang: 'cpp', editor_font_size: 14, editor_tab: 4,
  editor_wrap: false, show_case_detail: true, auto_next: false,
  collapse_problem: false, collapse_solutions: true,
  notify_ticket: true, notify_reply: true, notify_mention: true,
  notify_system: true, notify_pm: true,
  show_email: false, public_submissions: true, allow_pm: true, show_checkin: true,
  signature: '', self_tags: [],
};

const PreferencesView = {
  data() {
    return {
      tab: 'ui',
      form: Object.assign({}, PREF_DEFAULTS,
        (store.user && store.user.preferences) ? store.user.preferences : {}),
      saving: false, tagText: '', tagColor: 'blue',
      tabs: [
        { key: 'ui', label: '界面显示' }, { key: 'editor', label: '代码编辑器' },
        { key: 'solve', label: '做题习惯' }, { key: 'community', label: '消息通知' },
        { key: 'privacy', label: '隐私设置' }, { key: 'tags', label: '个性标签' },
      ],
      palette: [['gold', '金'], ['purple', '紫'], ['cyan', '青'], ['red', '红'],
        ['orange', '橙'], ['green', '绿'], ['blue', '蓝'], ['gray', '灰'], ['brown', '棕']],
    };
  },
  created() {
    if (store.user && store.user.preferences) {
      this.form = Object.assign({}, PREF_DEFAULTS, store.user.preferences);
    }
    // 个性标签色板从服务端拉，避免前后端颜色键不一致
    Api.get('/user-tags').then(d => { if (d.palette && d.palette.length) this.palette = d.palette.map(p => [p.key, p.label]); }).catch(() => {});
  },
  watch: {
    'form.theme'(v) { this.$root.applyTheme(v === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : v); },
    'form.rail_open'(v) { this.$root.railOpen = !!v; },
    'form.font_size'(v) { document.documentElement.style.setProperty('--prefs-font', v + 'px'); },
    'form.editor_font_size'(v) { document.documentElement.style.setProperty('--prefs-code-font', v + 'px'); },
    'form.editor_tab'(v) { document.documentElement.style.setProperty('--prefs-tab', v + 'ch'); },
    'form.editor_wrap'(v) { document.documentElement.style.setProperty('--prefs-wrap', v ? 'pre-wrap' : 'pre'); },
  },
  methods: {
    applyLive() {
      const p = this.form;
      const t = p.theme === 'system'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : p.theme;
      this.$root.applyTheme(t);
      this.$root.railOpen = !!p.rail_open;
      document.documentElement.style.setProperty('--prefs-font', p.font_size + 'px');
      document.documentElement.style.setProperty('--prefs-code-font', p.editor_font_size + 'px');
      document.documentElement.style.setProperty('--prefs-tab', p.editor_tab + 'ch');
      document.documentElement.style.setProperty('--prefs-wrap', p.editor_wrap ? 'pre-wrap' : 'pre');
      LS.set('oj_lang', p.default_lang);
    },
    async save() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      this.saving = true;
      try {
        const d = await Api.put('/preferences', this.form);
        this.form = Object.assign({}, PREF_DEFAULTS, d.preferences);
        store.user.preferences = d.preferences;
        store.user.tags = store.user.tags || [];
        this.applyLive();
        toast('偏好设置已保存', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.saving = false;
    },
    async reset() {
      if (!confirm('恢复全部默认设置？')) return;
      this.form = Object.assign({}, PREF_DEFAULTS);
      await this.save();
    },
    addSelfTag() {
      const t = this.tagText.trim();
      if (!t) return toast('请输入标签文字', 'err');
      if (this.form.self_tags.length >= 5) return toast('个性标签最多 5 个', 'err');
      if (this.form.self_tags.some(x => x.t === t)) return toast('已有同名标签', 'err');
      this.form.self_tags.push({ t: t.slice(0, 12), c: this.tagColor });
      this.tagText = '';
    },
    removeSelfTag(i) { this.form.self_tags.splice(i, 1); },
  },
  template: `
  <div style="max-width:880px">
    <div class="page-head">
      <div>
        <h1 class="page-title">偏好设置</h1>
        <p class="page-sub">像洛谷一样按自己的习惯定制界面、编辑器、做题与隐私；设置保存在账号中，换设备也生效</p>
      </div>
    </div>
    <div v-if="!store.user" class="card"><div class="empty">请先登录后再设置偏好</div></div>
    <template v-else>
      <div class="pf-layout">
        <aside class="pf-nav card">
          <button v-for="t in tabs" :key="t.key" class="pf-nav-item"
                  :class="{ on: tab === t.key }" @click="tab = t.key">{{ t.label }}</button>
        </aside>
        <div class="card card-pad pf-body">
          <!-- 界面 -->
          <template v-if="tab === 'ui'">
            <div class="card-title mb-3">界面显示</div>
            <div class="pf-row"><div><b>主题外观</b><div class="hint-text">亮色 / 暗色 / 跟随系统，切换即时预览</div></div>
              <select class="input" style="width:auto" v-model="form.theme">
                <option value="light">亮色</option><option value="dark">暗色</option><option value="system">跟随系统</option>
              </select></div>
            <div class="pf-row"><div><b>正文字号</b><div class="hint-text">调整题面与讨论内容的阅读字号</div></div>
              <div class="flex items-center gap-2"><input type="range" min="12" max="18" v-model.number="form.font_size">
                <span class="mono" style="min-width:42px;text-align:right">{{ form.font_size }}px</span></div></div>
            <div class="pf-row"><div><b>默认展开左侧导航</b><div class="hint-text">关闭时侧栏收成 60px 图标条，点箭头展开</div></div>
              <input type="checkbox" v-model="form.rail_open"></div>
            <div class="pf-row"><div><b>题库每页条数</b><div class="hint-text">列表页一次显示多少道题</div></div>
              <select class="input" style="width:auto" v-model.number="form.page_size">
                <option :value="20">20</option><option :value="30">30</option>
                <option :value="50">50</option><option :value="100">100</option>
              </select></div>
            <div class="pf-row"><div><b>题库默认排序</b><div class="hint-text">打开题库时的排序方式</div></div>
              <select class="input" style="width:auto" v-model="form.default_sort">
                <option value="code">按题号</option><option value="difficulty">按难度</option>
                <option value="pass_rate">按通过率</option><option value="submissions">按提交数</option>
              </select></div>
          </template>

          <!-- 编辑器 -->
          <template v-if="tab === 'editor'">
            <div class="card-title mb-3">代码编辑器</div>
            <div class="pf-row"><div><b>默认提交语言</b><div class="hint-text">打开题目页时预选的语言</div></div>
              <select class="input" style="width:auto" v-model="form.default_lang">
                <option value="cpp">C++</option><option value="c">C</option>
                <option value="python3">Python 3</option><option value="javascript">JavaScript</option>
              </select></div>
            <div class="pf-row"><div><b>代码字号</b><div class="hint-text">影响所有代码输入框与提交详情</div></div>
              <div class="flex items-center gap-2"><input type="range" min="12" max="20" v-model.number="form.editor_font_size">
                <span class="mono" style="min-width:42px;text-align:right">{{ form.editor_font_size }}px</span></div></div>
            <div class="pf-row"><div><b>Tab 缩进宽度</b><div class="hint-text">按 Tab 时的缩进空格数</div></div>
              <select class="input" style="width:auto" v-model.number="form.editor_tab">
                <option :value="2">2 空格</option><option :value="4">4 空格</option><option :value="8">8 空格</option>
              </select></div>
            <div class="pf-row"><div><b>长行自动换行</b><div class="hint-text">关闭时可横向滚动查看长代码</div></div>
              <input type="checkbox" v-model="form.editor_wrap"></div>
          </template>

          <!-- 做题 -->
          <template v-if="tab === 'solve'">
            <div class="card-title mb-3">做题习惯</div>
            <div class="pf-row"><div><b>评测后默认展开测试点详情</b><div class="hint-text">逐点显示耗时、内存与结果</div></div>
              <input type="checkbox" v-model="form.show_case_detail"></div>
            <div class="pf-row"><div><b>AC 后提示下一题</b><div class="hint-text">通过后给出「随机下一题」快捷入口</div></div>
              <input type="checkbox" v-model="form.auto_next"></div>
            <div class="pf-row"><div><b>题面默认折叠</b><div class="hint-text">喜欢清爽界面时可先收起题目描述</div></div>
              <input type="checkbox" v-model="form.collapse_problem"></div>
            <div class="pf-row"><div><b>题解区默认折叠</b><div class="hint-text">避免做题时被剧透，点开再看</div></div>
              <input type="checkbox" v-model="form.collapse_solutions"></div>
          </template>

          <!-- 通知 -->
          <template v-if="tab === 'community'">
            <div class="card-title mb-3">消息通知</div>
            <div class="pf-row"><div><b>工单状态变更</b><div class="hint-text">投稿 / 反馈被处理时提醒</div></div>
              <input type="checkbox" v-model="form.notify_ticket"></div>
            <div class="pf-row"><div><b>帖子与题解回复</b><div class="hint-text">有人回复你的讨论或题解</div></div>
              <input type="checkbox" v-model="form.notify_reply"></div>
            <div class="pf-row"><div><b>讨论区 @ 提醒</b><div class="hint-text">别人在内容里提到你</div></div>
              <input type="checkbox" v-model="form.notify_mention"></div>
            <div class="pf-row"><div><b>系统公告与审核结果</b><div class="hint-text">包括成就解锁、标签审核等</div></div>
              <input type="checkbox" v-model="form.notify_system"></div>
            <div class="pf-row"><div><b>私信提醒</b><div class="hint-text">收到新私信时通知</div></div>
              <input type="checkbox" v-model="form.notify_pm"></div>
            <div class="pf-row"><div><b>论坛签名档</b><div class="hint-text">显示在讨论区发帖人信息下方</div></div>
              <input class="input" style="width:260px" v-model="form.signature" maxlength="120" placeholder="一句话签名…"></div>
          </template>

          <!-- 隐私 -->
          <template v-if="tab === 'privacy'">
            <div class="card-title mb-3">隐私设置</div>
            <div class="pf-row"><div><b>允许他人给我发私信</b><div class="hint-text">关闭后别人给你发私信会被服务端拒绝</div></div>
              <input type="checkbox" v-model="form.allow_pm"></div>
            <div class="pf-row"><div><b>在个人主页公开邮箱</b><div class="hint-text">关闭时只有本人与有权限的管理员可见</div></div>
              <input type="checkbox" v-model="form.show_email"></div>
            <div class="pf-row"><div><b>公开提交记录</b><div class="hint-text">关闭后他人无法从主页查看你的提交列表</div></div>
              <input type="checkbox" v-model="form.public_submissions"></div>
            <div class="pf-row"><div><b>个人主页显示签到日历</b><div class="hint-text">展示最近 30 天打卡情况</div></div>
              <input type="checkbox" v-model="form.show_checkin"></div>
          </template>

          <!-- 个性标签 -->
          <template v-if="tab === 'tags'">
            <div class="card-title mb-1">自定义个性标签</div>
            <p class="hint-text" style="margin-top:0">
              最多 5 个，会显示在你的昵称旁，与管理员授予的官方头衔分开保存、互不覆盖。
            </p>
            <div class="flex gap-2 wrap items-center mb-3">
              <input class="input" style="flex:1;min-width:150px" v-model="tagText" maxlength="12"
                     @keyup.enter="addSelfTag" placeholder="如：算法爱好者、2026 级、坐标轴">
              <select class="input" style="width:auto" v-model="tagColor">
                <option v-for="p in palette" :key="p[0]" :value="p[0]">{{ p[1] }}</option>
              </select>
              <button class="btn btn-primary" @click="addSelfTag">添加</button>
            </div>
            <div class="flex gap-2 wrap">
              <span v-for="(t, i) in form.self_tags" :key="i" class="tg-self" :class="'tg-' + (t.c || 'blue')">
                {{ t.t }} <button @click="removeSelfTag(i)" title="移除">×</button>
              </span>
              <span v-if="!form.self_tags.length" class="text-3 text-sm">还没有设置个性标签</span>
            </div>
          </template>

          <div class="pf-foot">
            <button class="btn" @click="reset">恢复默认</button>
            <button class="btn btn-primary" :disabled="saving" @click="save">
              {{ saving ? '保存中…' : '保存设置' }}</button>
          </div>
        </div>
      </div>
    </template>
  </div>`,
};

/* ------------------------------------------------------------ 签到与成就 */
const AchievementsView = {
  data() {
    return { loading: true, items: [], checkin: null, unlockedCount: 0, total: 0,
             isSelf: false, tab: 'all', busy: false };
  },
  async created() { await this.load(); },
  methods: {
    async load() {
      this.loading = true;
      try {
        const q = store.user ? '' : '';
        const d = await Api.get('/achievements' + q);
        this.items = d.items || [];
        this.checkin = d.checkin;
        this.unlockedCount = d.unlocked_count || 0;
        this.total = d.total || 0;
        this.isSelf = !!d.is_self;
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async checkIn() {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      this.busy = true;
      try {
        const d = await Api.post('/checkin');
        this.checkin = d;
        toast(d.first_today ? '签到成功，继续加油！' : '今天已经签过到啦', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.busy = false;
    },
    async refresh() {
      try {
        const d = await Api.post('/achievements/refresh');
        toast(d.new.length ? '新解锁 ' + d.new.length + ' 个成就！' : '成就已是最新', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
    },
    filtered() {
      if (this.tab === 'done') return this.items.filter(x => x.unlocked);
      if (this.tab === 'todo') return this.items.filter(x => !x.unlocked);
      return this.items;
    },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">成就与签到</h1>
        <p class="page-sub">记录刷题路上的每一个里程碑 · 每日签到，保持手感</p>
      </div>
      <button v-if="store.user" class="btn" @click="refresh">刷新成就</button>
    </div>

    <div v-if="loading" class="empty">加载中…</div>
    <template v-else>
      <div v-if="checkin" class="card card-pad mb-4">
        <div class="flex items-center gap-4 wrap">
          <div>
            <div class="card-title mb-1">每日签到</div>
            <div class="text-sm text-2">连续 <b>{{ checkin.streak }}</b> 天 · 累计 <b>{{ checkin.total }}</b> 天</div>
          </div>
          <button v-if="isSelf" class="btn btn-primary" :disabled="checkin.today_checked || busy"
                  @click="checkIn">{{ checkin.today_checked ? '✓ 今日已签到' : (busy ? '签到中…' : '立即签到') }}</button>
        </div>
        <div class="ac-cal mt-3">
          <div v-for="c in checkin.calendar" :key="c.day" class="ac-cell"
               :class="{ on: c.checked, today: c.day === checkin.today }"
               :title="c.day + (c.checked ? ' 已签到' : ' 未签到')"></div>
        </div>
        <div class="flex gap-2 text-xs text-3 mt-2">
          <span>近 30 天</span><span style="margin-left:auto">深色 = 已签到</span>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">成就勋章
            <span class="text-3" style="font-size:12px;font-weight:500">已解锁 {{ unlockedCount }} / {{ total }}</span></div>
          <div class="flex gap-2">
            <button class="tg-tab" :class="{ on: tab === 'all' }" @click="tab='all'">全部</button>
            <button class="tg-tab" :class="{ on: tab === 'done' }" @click="tab='done'">已解锁</button>
            <button class="tg-tab" :class="{ on: tab === 'todo' }" @click="tab='todo'">未解锁</button>
          </div>
        </div>
        <div class="ac-grid">
          <div v-for="a in filtered()" :key="a.key" class="ac-card" :class="{ locked: !a.unlocked }">
            <div class="ac-icon">{{ a.icon }}</div>
            <div class="ac-info">
              <div class="flex items-center gap-2">
                <b>{{ a.name }}</b><span class="chip" style="font-size:10px">{{ a.tier }}</span>
              </div>
              <div class="text-xs text-3 mt-1">{{ a.desc }}</div>
              <div class="bar-track mt-2" style="height:5px"><div class="bar-fill" :style="{width: a.percent + '%'}"></div></div>
              <div class="text-xs text-3 mt-1">{{ a.unlocked ? '✓ 已解锁' : (a.progress + ' / ' + a.target) }}</div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>`,
};

/* ------------------------------------------------------------ 题目标签提名 / 投票面板 */
const TagPanel = {
  props: { problem: { type: Object, required: true } },
  data() {
    return {
      state: { approved: [], pending: [], can_edit: false, can_vote: false },
      catalog: [], q: '', name: '', category: '算法', color: 'blue', busy: false,
      tgColors: TG_COLORS, tgCategories: TG_CATEGORIES,
    };
  },
  created() { this.load(); },
  methods: {
    async load() {
      try {
        this.state = await Api.get('/problems/' + this.problem.id + '/tags');
      } catch (e) { /* 题目不可见时静默 */ }
      try {
        const d = await Api.get('/tags?size=100');
        this.catalog = d.items || [];
      } catch (e) {}
    },
    suggestions() {
      const q = this.q.trim();
      const used = new Set(this.state.approved.map(x => x.name).concat(this.state.pending.map(x => x.name)));
      return this.catalog.filter(t => !used.has(t.name) && (!q || t.name.includes(q) || (t.intro || '').includes(q))).slice(0, 8);
    },
    async nominate(t) {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      this.busy = true;
      try {
        const body = t && t.id
          ? { tag_id: t.id }
          : { name: (t && t.name) || this.name.trim(), category: this.category, color: this.color };
        if (!body.name && !body.tag_id) { toast('请输入自定义标签名', 'err'); this.busy = false; return; }
        this.state = await Api.post('/problems/' + this.problem.id + '/tags', body);
        this.name = ''; this.q = '';
        toast('标签已提名，2 票通过后自动生效', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      this.busy = false;
    },
    async vote(tid, v) {
      if (!store.user) return window.dispatchEvent(new CustomEvent('oj-login'));
      try {
        this.state = await Api.post('/problems/' + this.problem.id + '/tags/' + tid + '/vote', { vote: v });
        toast(v > 0 ? '已投赞成票' : '已投反对票');
      } catch (e) { toast(e.message, 'err'); }
    },
    async remove(tid) {
      try {
        this.state = await Api.del('/problems/' + this.problem.id + '/tags/' + tid);
        toast('已移除标签');
      } catch (e) { toast(e.message, 'err'); }
    },
    async review(tid, action) {
      try {
        this.state = await Api.post('/problems/' + this.problem.id + '/tags/' + tid + '/review', { action });
        toast('已处理');
      } catch (e) { toast(e.message, 'err'); }
    },
  },
  template: `
  <details class="tg-panel">
    <summary class="tg-panel-sum">
      <span>🏷 题目标签</span>
      <span class="text-3">{{ state.approved.length }} 个</span>
      <span class="tg-add">＋ 提名</span>
    </summary>
    <div class="tg-panel-body">
      <div class="flex gap-1 wrap">
        <span v-for="t in state.approved" :key="t.tag_id" class="tg-self" :class="'tg-' + t.color">
          <a :href="'#/tag/' + t.tag_id">{{ t.name }}</a>
          <button v-if="state.can_edit" @click="remove(t.tag_id)" title="移除标签">×</button>
        </span>
        <span v-if="!state.approved.length" class="text-xs text-3">暂无标签，来提名第一个吧</span>
      </div>
      <div v-if="state.pending.length" class="tg-pending mt-2">
        <div class="text-xs text-3 mb-1">待投票生效的提名（2 票通过 / -2 票撤销）</div>
        <div v-for="t in state.pending" :key="t.tag_id" class="tg-vote-row">
          <span class="tg-pill" :class="'tg-' + t.color">{{ t.name }}</span>
          <span class="text-xs text-3">{{ t.votes }} 票 · {{ t.proposer_name || '成员' }} 提名</span>
          <span class="flex gap-1" style="margin-left:auto">
            <template v-if="state.can_edit">
              <button class="btn btn-sm btn-primary" @click="review(t.tag_id,'approve')">通过</button>
              <button class="btn btn-sm" @click="review(t.tag_id,'reject')">驳回</button>
            </template>
            <template v-else-if="state.can_vote && t.my_vote !== 1">
              <button class="btn btn-sm" :disabled="busy" @click="vote(t.tag_id,1)">＋ 赞成</button>
            </template>
            <button v-if="state.can_vote && t.my_vote !== -1" class="btn btn-sm" :disabled="busy"
                    @click="vote(t.tag_id,-1)">－ 反对</button>
          </span>
        </div>
      </div>
      <div class="tg-nominate mt-2" v-if="store.user">
        <input class="input" style="height:30px;font-size:12px" v-model="q" placeholder="搜索已有标签…">
        <div class="flex gap-1 wrap mt-2">
          <button v-for="t in suggestions()" :key="t.id" class="chip" :disabled="busy"
                  @click="nominate(t)">＋ {{ t.name }}</button>
          <span v-if="!suggestions().length" class="text-xs text-3">没有更多候选，可在下方自定义</span>
        </div>
        <div class="flex gap-1 mt-2">
          <input class="input" style="height:30px;font-size:12px;flex:1" v-model="name" maxlength="16"
                 @keyup.enter="nominate(null)" placeholder="自定义新标签名…">
          <button class="btn btn-sm btn-primary" :disabled="busy" @click="nominate(null)">提名</button>
        </div>
        <div class="flex gap-1 mt-2">
          <select class="input" style="height:28px;font-size:11px;width:auto" v-model="category">
            <option v-for="c in tgCategories" :key="c" :value="c">{{ c }}</option>
          </select>
          <select class="input" style="height:28px;font-size:11px;width:auto" v-model="color">
            <option v-for="(label, k) in tgColors" :key="k" :value="k">{{ label }}色</option>
          </select>
        </div>
      </div>
      <a href="#/tags" class="link text-xs mt-2" style="display:inline-block">去标签广场 →</a>
    </div>
  </details>`,
};

/* ===== js/views6.js ===== */
/* ============================================================
   v6：投资市场 / 全页题目编辑器 / 全页比赛编辑器 / 题目评定与 AI 审题
   —— 模仿洛谷的宽屏编辑器布局：占满主内容区，分栏分区卡片，左信息右配置
   ============================================================ */

/* ------------------------------ 投资市场 ------------------------------ */
const InvestView = {
  data() {
    return {
      tab: 'market', loading: true, market: [], mq: '', mpage: 1, pages: 1,
      portfolio: null, board: [], canInvest: false, busy: false,
    };
  },
  async created() {
    this.canInvest = !!store.user;
    await Promise.all([this.loadMarket(), this.loadPortfolio(), this.loadBoard()]);
  },
  methods: {
    fmtTime,
    async loadMarket() {
      this.loading = true;
      try {
        const qs = new URLSearchParams({ page: this.mpage, q: this.mq });
        const d = await Api.get('/invest/market?' + qs.toString());
        this.market = d.items || [];
        this.pages = d.pages || 1;
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async loadPortfolio() {
      if (!store.user) return;
      try { this.portfolio = await Api.get('/invest/portfolio'); } catch (e) {}
    },
    async loadBoard() {
      try { this.board = (await Api.get('/invest/leaderboard')).items || []; } catch (e) {}
    },
    async trade(it, side, shares) {
      if (!store.user) return this.$root.openAuth('login');
      this.busy = true;
      try {
        const d = await Api.post('/invest/' + side, { problem_id: it.problem_id, shares: shares || 1 });
        toast(side === 'buy'
          ? '买入成功：花费 ' + d.cost + ' YM，持有 ' + d.shares + ' 份'
          : '卖出成功：获得 ' + d.income + ' YM（盈亏 ' + (d.profit >= 0 ? '+' : '') + d.profit + '）', 'ok');
        await Promise.all([this.loadMarket(), this.loadPortfolio(), this.loadBoard()]);
      } catch (e) { toast(e.message, 'err'); }
      this.busy = false;
    },
    onSearch() { clearTimeout(this._t); this._t = setTimeout(() => { this.mpage = 1; this.loadMarket(); }, 280); },
  },
  template: `
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">投资市场</h1>
        <p class="page-sub">用 YM 值投资题目份额，题目越热门、质量越高，份额价格越高；涨跌盈亏实时结算</p>
      </div>
      <a href="#/rank" class="btn btn-ghost btn-sm">Rating & YM →</a>
    </div>

    <div class="card jg-toolbar">
      <div class="tg-tabs">
        <button class="tg-tab" :class="{ on: tab === 'market' }" @click="tab='market'">题目市场</button>
        <button class="tg-tab" :class="{ on: tab === 'mine' }" @click="tab='mine';loadPortfolio()">我的持仓</button>
        <button class="tg-tab" :class="{ on: tab === 'board' }" @click="tab='board'">投资榜</button>
      </div>
      <input v-if="tab==='market'" class="input jg-search" v-model="mq" @input="onSearch" placeholder="搜索题号或标题…">
    </div>

    <!-- 我的持仓概览 -->
    <div v-if="portfolio && tab === 'mine'" class="grid grid-4 gap-3 mb-3">
      <div class="card card-pad stat-card"><div class="text-2">可用 YM</div><div class="num big">{{ portfolio.cash }}</div></div>
      <div class="card card-pad stat-card"><div class="text-2">持仓市值</div><div class="num big">{{ portfolio.holdings_value }}</div></div>
      <div class="card card-pad stat-card"><div class="text-2">累计盈亏</div><div class="num big" :style="{color: portfolio.profit>=0?'var(--ok)':'var(--err)'}">{{ portfolio.profit>=0?'+':'' }}{{ portfolio.profit }}</div></div>
      <div class="card card-pad stat-card"><div class="text-2">总资产</div><div class="num big" style="color:var(--brand)">{{ portfolio.net_worth }}</div></div>
    </div>

    <!-- 题目市场 -->
    <div v-if="tab === 'market'" class="card">
      <div v-if="loading" class="empty">加载中…</div>
      <div v-else-if="!market.length" class="empty">暂时没有可投题目</div>
      <div v-else class="jg-list">
        <div v-for="it in market" :key="it.problem_id" class="iv-row">
          <div class="iv-main">
            <div class="jg-line">
              <a :href="'#/problem/' + it.problem_id" class="link" style="font-weight:700">{{ it.code }}</a>
              <a :href="'#/problem/' + it.problem_id" class="jg-target">{{ it.title }}</a>
              <diff-tag :diff="it.difficulty"></diff-tag>
              <span v-if="it.quality > 0" class="chip tg-gold">★ {{ it.quality }}</span>
            </div>
            <div class="jg-meta">
              <span>份额价 <b class="num">{{ it.price }}</b> YM</span>
              <span>·</span><span>投标人 {{ it.holders }}</span>
              <span>·</span><span>提交 {{ it.submissions }} / AC {{ it.accepted }}</span>
            </div>
          </div>
          <div class="iv-ops" v-if="canInvest">
            <button class="btn btn-sm" :disabled="busy" @click="trade(it,'buy',1)">买入 1 份</button>
            <button class="btn btn-sm" :disabled="busy" @click="trade(it,'buy',10)">买入 10 份</button>
          </div>
        </div>
      </div>
      <div class="jg-pager" v-if="pages > 1">
        <button class="btn btn-sm" :disabled="mpage<=1" @click="mpage--;loadMarket()">上一页</button>
        <span class="text-3 text-xs">第 {{ mpage }} / {{ pages }} 页</span>
        <button class="btn btn-sm" :disabled="mpage>=pages" @click="mpage++;loadMarket()">下一页</button>
      </div>
    </div>

    <!-- 我的持仓 -->
    <div v-else-if="tab === 'mine'" class="card">
      <div v-if="!store.user" class="empty">请先登录查看持仓</div>
      <div v-else-if="!portfolio || !portfolio.items.length" class="empty">还没有持仓，去题目市场买入第一份吧</div>
      <div v-else class="jg-list">
        <div v-for="it in portfolio.items" :key="it.problem_id" class="iv-row">
          <div class="iv-main">
            <div class="jg-line">
              <a :href="'#/problem/' + it.problem_id" class="link" style="font-weight:700">{{ it.code }}</a>
              <span class="jg-target">{{ it.title }}</span>
              <span class="chip">{{ it.shares }} 份</span>
            </div>
            <div class="jg-meta">
              <span>现价 {{ it.price }}</span><span>·</span>
              <span>成本 {{ it.cost }}</span><span>·</span>
              <span>市值 {{ it.market_value }}</span><span>·</span>
              <span :style="{color: it.profit>=0?'var(--ok)':'var(--err)'}">盈亏 {{ it.profit>=0?'+':'' }}{{ it.profit }}</span>
            </div>
          </div>
          <div class="iv-ops">
            <button class="btn btn-sm" :disabled="busy" @click="trade(it,'sell',1)">卖出 1 份</button>
            <button class="btn btn-sm btn-danger" :disabled="busy" @click="trade(it,'sell',it.shares)">全部卖出</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 投资榜 -->
    <div v-else class="card">
      <div v-if="!board.length" class="empty">暂无数据</div>
      <div v-else class="rank-list">
        <a v-for="it in board" :key="it.id" :href="'#/user/' + it.id" class="rank-row">
          <span class="rank-pos" :class="'pos-' + (it.position <= 3 ? it.position : 'n')">{{ it.position }}</span>
          <avatar :name="it.nickname || it.username" size="sm" :src="it.avatar"></avatar>
          <span class="rank-name" :class="'n-' + it.color">{{ it.nickname || it.username }}</span>
          <span class="rank-solved text-3">可用 {{ it.cash }} YM</span>
          <span class="rank-score num">{{ it.net_worth }}</span>
        </a>
      </div>
    </div>
  </div>`,
};

/* ------------------------------ 题目评定与 AI 审题（挂题目详情页内） ------------------------------ */
const ReviewPanel = {
  props: { pid: { type: [Number, String], required: true } },
  data() {
    return { loading: true, d: null, diff: '', quality: 0, comment: '', saving: false,
      aiBusy: false, aiMsg: '', aiConfig: null, showAi: false };
  },
  async created() {
    await this.load();
    if (this.can('ai.check')) {
      Api.get('/admin/ai-check/config').then(x => { this.aiConfig = x; }).catch(() => {});
    }
  },
  methods: {
    fmtTime,
    async load() {
      this.loading = true;
      try {
        this.d = await Api.get('/problems/' + this.pid + '/reviews');
        if (this.d.mine) {
          this.diff = this.d.mine.difficulty || '';
          this.quality = this.d.mine.quality || 0;
          this.comment = this.d.mine.comment || '';
        }
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async save() {
      if (!store.user) return this.$root.openAuth('login');
      if (!this.diff) return toast('请选择你认为的难度', 'err');
      this.saving = true;
      try {
        await Api.post('/problems/' + this.pid + '/reviews',
          { difficulty: this.diff, quality: this.quality, comment: this.comment });
        toast('评定已提交，感谢反馈（+5 YM）', 'ok');
        await this.load();
      } catch (e) { toast(e.message, 'err'); }
      this.saving = false;
    },
    async runAiCheck() {
      this.aiBusy = true; this.aiMsg = '';
      try {
        const r = await Api.post('/admin/problems/' + this.pid + '/ai-check', {});
        this.aiMsg = '检测完成：' + r.verdict + '（AI 概率 ' + r.ai_probability + '%）· 来源 ' + r.source;
        toast(this.aiMsg, 'ok');
        await this.load();
      } catch (e) { this.aiMsg = e.message; toast(e.message, 'err'); }
      this.aiBusy = false;
    },
    async saveConfig() {
      const key = prompt('请输入 gptzero.com 的 API Key（留空清空）：', '');
      if (key === null) return;
      try {
        await Api.put('/admin/ai-check/config', { api_key: key });
        this.aiConfig = await Api.get('/admin/ai-check/config');
        toast('已保存', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    },
  },
  template: `
    <details class="card tg-panel" style="margin-top:14px">
      <summary class="tg-summary">📊 难度 / 质量评定与审题 <span class="text-3" style="font-weight:400;font-size:12px">（点开查看）</span></summary>
      <div style="padding:14px 18px 18px" v-if="loading">加载中…</div>
      <div style="padding:14px 18px 18px" v-else-if="d">
        <div class="flex gap-3" style="flex-wrap:wrap;align-items:center">
          <span class="chip">社区质量 ★ {{ d.quality_avg || '—' }}（{{ d.quality_count }} 人）</span>
          <span v-if="d.problem.ai_rate >= 0" class="chip"
                :class="d.problem.ai_rate >= 50 ? 'tg-red' : 'tg-green'">
            AI 率 {{ d.problem.ai_rate }}%
          </span>
          <span v-if="d.difficulty_votes && Object.keys(d.difficulty_votes).length" class="text-xs text-3">
            难度投票：{{ Object.keys(d.difficulty_votes).map(k => k + '×' + d.difficulty_votes[k]).join('，') }}
          </span>
        </div>

        <div class="mt-3" v-if="store.user">
          <div class="text-sm" style="font-weight:650;margin-bottom:8px">我的评定</div>
          <div class="flex gap-2 mb-2" style="flex-wrap:wrap;align-items:center">
            <span class="text-xs text-3">难度</span>
            <select class="select" style="width:auto;height:30px;font-size:12px" v-model="diff">
              <option value="">请选择</option>
              <option v-for="x in diffOrder()" :key="x" :value="x">{{ x }}</option>
            </select>
            <span class="text-xs text-3 ml-2">质量</span>
            <button v-for="n in 5" :key="n" type="button" class="link-btn"
                    style="font-size:18px;padding:0 2px" :style="{opacity: quality>=n?1:.3}"
                    @click="quality=n">★</button>
          </div>
          <textarea class="textarea" rows="2" v-model="comment" placeholder="说说这道题的出题质量、题面清晰度…（选填）"></textarea>
          <button class="btn btn-sm btn-primary mt-2" :disabled="saving" @click="save">{{ saving ? '提交中…' : '提交评定' }}</button>
        </div>

        <!-- 管理员审题（仅持 ai.check 权限可见） -->
        <div v-if="can('ai.check')" class="tg-nominate mt-3">
          <div class="flex gap-2" style="flex-wrap:wrap;align-items:center">
            <b class="text-sm">管理员审题（gptzero.com）</b>
            <button class="btn btn-sm" :disabled="aiBusy" @click="runAiCheck">
              {{ aiBusy ? '检测中…' : '检测 AI 率' }}
            </button>
            <button class="btn btn-sm btn-ghost" @click="showAi = !showAi">API 配置</button>
            <button v-if="can('system.config')" class="btn btn-sm btn-ghost" @click="saveConfig">设置 Key</button>
          </div>
          <div v-if="aiConfig" class="hint-text mt-1">
            状态：{{ aiConfig.configured ? '已配置 ' + aiConfig.masked_key : '未配置 API Key' }} · {{ aiConfig.endpoint }}
          </div>
          <div v-if="aiMsg" class="hint-text mt-1">{{ aiMsg }}</div>
          <div v-if="showAi" class="hint-text mt-1">
            仅管理员可调用；检测结果写入 ai_checks 表并展示在题目页，用于审题与反 AI 生成题面。
          </div>
        </div>

        <div v-if="d.reviews && d.reviews.length" class="mt-3">
          <div class="text-sm" style="font-weight:650;margin-bottom:8px">近期评定</div>
          <div v-for="r in d.reviews.slice(0,8)" :key="r.id" class="tg-vote-row">
            <a :href="'#/user/' + r.user_id" class="link text-xs">{{ r.nickname || r.username }}</a>
            <span class="chip" v-if="r.difficulty">{{ r.difficulty }}</span>
            <span class="text-xs tg-gold" v-if="r.quality">{{ '★'.repeat(r.quality) }}</span>
            <span class="text-xs text-2">{{ r.comment }}</span>
          </div>
        </div>
      </div>
    </details>`,
};

/* ------------------------------ 全页题目编辑器 ------------------------------ */
const ProblemEditorView = {
  components: { DiffTag },
  props: { id: { type: [String, Number], default: '' } },
  data() {
    return {
      loading: false, saving: false, e: null,
      meta: { difficulties: [] },
      dataToken: '', dataInfo: null, dataUploading: false, tcManual: false,
      cpTags: [],
    };
  },
  async created() {
    this.meta = await Api.get('/meta').catch(() => ({ difficulties: [] }));
    if (this.id) await this.loadProblem(this.id);
    else this.e = this.blank();
  },
  methods: {
    blank() {
      return {
        code: '', title: '', difficulty: '普及-', tags: '',
        description: '', input_format: '', output_format: '', hint: '',
        samples: [{ input: '', output: '' }], testcases: [{ input: '', output: '' }],
        time_limit: 1000, memory_limit: 256, compare_mode: 'exact',
        problem_type: 'standard', partial: false,
        spj_lang: 'python3', spj_code: '', interactor_lang: 'python3', interactor_code: '',
        visible: 1, visibility: 'public', has_data: false, data_cases: 0,
        quality: 0, ai_rate: -1,
      };
    },
    async loadProblem(id) {
      this.loading = true;
      try {
        const full = await Api.get('/problems/' + id);
        const tc = this.can('testcase.view')
          ? await Api.get('/problems/' + id + '/testcases').catch(() => ({ items: [] }))
          : { items: [] };
        this.e = {
          ...this.blank(), ...full,
          tags: (full.tags || []).join(','),
          samples: (full.samples || []).length ? full.samples : [{ input: '', output: '' }],
          testcases: tc.items.length ? tc.items : [{ input: '', output: '' }],
          visible: full.visible ? 1 : 0,
        };
        if (full.has_data) this.dataInfo = { cases: full.data_cases, bytes: full.data_bytes };
        else this.tcManual = true;
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    addRow(arr) { arr.push({ input: '', output: '' }); },
    removeRow(arr, i) { arr.splice(i, 1); },
    async uploadData(ev) {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      if (!/\.zip$/i.test(file.name)) return toast('请选择 .zip 文件', 'err');
      this.dataUploading = true;
      try {
        if (this.e.id) {
          const d = await Api.upload('/problems/' + this.e.id + '/data', file);
          this.dataInfo = { cases: d.cases, bytes: d.bytes };
          this.e.has_data = true;
          toast('数据包已生效：' + d.cases + ' 组', 'ok');
        } else {
          const d = await Api.upload('/uploads/testdata', file);
          this.dataToken = d.token;
          this.dataInfo = { cases: d.cases };
          toast('数据包已就绪，保存题目后生效', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); }
      this.dataUploading = false;
    },
    async save() {
      const e = this.e;
      if (!e.title || !e.title.trim()) return toast('请填写题目标题', 'err');
      if (e.problem_type === 'interactive' && !(e.interactor_code || '').trim())
        return toast('交互题需要填写交互器源码', 'err');
      if (e.compare_mode === 'spj' && !(e.spj_code || '').trim())
        return toast('SPJ 需要填写评测器源码', 'err');
      this.saving = true;
      const body = {
        code: e.code, title: e.title, difficulty: e.difficulty, tags: e.tags,
        description: e.description, input_format: e.input_format,
        output_format: e.output_format, hint: e.hint,
        samples: e.samples, time_limit: Number(e.time_limit),
        memory_limit: Number(e.memory_limit), compare_mode: e.compare_mode,
        problem_type: e.problem_type, partial: e.partial ? 1 : 0,
        spj_lang: e.compare_mode === 'spj' ? (e.spj_lang || 'python3') : '',
        spj_code: e.compare_mode === 'spj' ? (e.spj_code || '') : '',
        interactor_lang: e.problem_type === 'interactive' ? (e.interactor_lang || 'python3') : '',
        interactor_code: e.problem_type === 'interactive' ? (e.interactor_code || '') : '',
        visible: Number(e.visible), visibility: e.visibility || 'public',
      };
      if (this.can('testcase.edit')) {
        body.testcases = e.testcases.filter(t => (t.input || '').length || (t.output || '').length);
        if (this.dataToken) body.data_token = this.dataToken;
      }
      try {
        let d;
        if (e.id) d = await Api.put('/problems/' + e.id, body);
        else d = await Api.post('/problems', body);
        toast('已保存', 'ok');
        location.hash = '#/problem/' + (e.id || d.id);
      } catch (err) { toast(err.message, 'err'); }
      this.saving = false;
    },
  },
  template: `
  <div class="full-page editor-page" v-if="e">
    <div class="page-head editor-head">
      <div>
        <div class="text-xs text-3 mb-1"><a href="#/admin" class="link">后台管理</a> / 题目编辑</div>
        <h1 class="page-title">{{ e.id ? '编辑题目 ' + (e.code || '') : '新建题目' }}</h1>
      </div>
      <div class="flex gap-2">
        <a :href="e.id ? '#/problem/' + e.id : '#/admin'" class="btn btn-ghost">取消</a>
        <button class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存题目' }}</button>
      </div>
    </div>

    <div class="editor-grid">
      <!-- 左侧：题面主区 -->
      <div class="editor-main">
        <div class="card card-pad mb-3">
          <div class="card-title mb-3">基本信息</div>
          <div class="grid grid-2 gap-3">
            <div class="field"><label class="label">题目标题 *</label>
              <input class="input" v-model="e.title" placeholder="例如：两数之和"></div>
            <div class="field"><label class="label">题目编号</label>
              <input class="input" v-model="e.code" placeholder="留空自动生成"></div>
          </div>
          <div class="grid grid-2 gap-3 mt-3">
            <div class="field"><label class="label">难度</label>
              <select class="select" v-model="e.difficulty">
                <option v-for="d in meta.difficulties" :key="d" :value="d">{{ d }}</option>
              </select></div>
            <div class="field"><label class="label">标签（逗号分隔）</label>
              <input class="input" v-model="e.tags" placeholder="动态规划,二分"></div>
          </div>
        </div>

        <div class="card card-pad mb-3">
          <div class="card-title mb-3">题目描述</div>
          <div class="field mb-3"><label class="label">题面（支持 Markdown / LaTeX）</label>
            <textarea class="textarea" rows="8" v-model="e.description" placeholder="描述题意、背景、约束…"></textarea></div>
          <div class="grid grid-2 gap-3">
            <div class="field"><label class="label">输入格式</label>
              <textarea class="textarea" rows="4" v-model="e.input_format"></textarea></div>
            <div class="field"><label class="label">输出格式</label>
              <textarea class="textarea" rows="4" v-model="e.output_format"></textarea></div>
          </div>
          <div class="field mt-3"><label class="label">提示</label>
            <textarea class="textarea" rows="2" v-model="e.hint"></textarea></div>
        </div>

        <div class="card card-pad mb-3">
          <div class="flex-between mb-3">
            <div class="card-title">样例</div>
            <button class="btn btn-sm" @click="addRow(e.samples)">+ 添加样例</button>
          </div>
          <div v-for="(s, i) in e.samples" :key="'s'+i" class="grid grid-2 gap-2 mb-2">
            <div>
              <div class="flex-between mb-1"><span class="text-xs text-3">样例输入 #{{ i+1 }}</span>
                <button class="link-btn text-xs" @click="removeRow(e.samples,i)">删除</button></div>
              <textarea class="textarea mono" rows="3" v-model="s.input"></textarea></div>
            <div>
              <div class="flex-between mb-1"><span class="text-xs text-3">样例输出 #{{ i+1 }}</span></div>
              <textarea class="textarea mono" rows="3" v-model="s.output"></textarea></div>
          </div>
        </div>

        <!-- 测试数据 -->
        <div class="card card-pad mb-3" v-if="can('testcase.edit')">
          <div class="card-title mb-3">测试数据</div>
          <div class="mb-3" style="border:1px dashed var(--border);border-radius:10px;padding:12px">
            <div class="flex items-center gap-3">
              <div style="flex:1">
                <b class="text-sm">整包上传（推荐）</b>
                <div class="hint-text">zip 内放成对 <code class="mono">x.in / x.out</code>，单包 ≤ 16 MB。
                  <template v-if="dataInfo">当前：<b>{{ dataInfo.cases }} 组测试点</b></template>
                </div>
              </div>
              <label class="btn btn-sm" style="cursor:pointer">
                {{ dataUploading ? '上传中…' : (dataInfo ? '重新上传' : '上传 zip') }}
                <input type="file" accept=".zip" style="display:none" :disabled="dataUploading" @change="uploadData">
              </label>
            </div>
            <div v-if="e.id && dataInfo" class="mt-2">
              <data-package :problem-id="e.id" :cases="dataInfo.cases" :bytes="e.data_bytes"></data-package>
            </div>
          </div>
          <button class="btn btn-sm" @click="tcManual = !tcManual">
            {{ tcManual ? '收起逐条录入' : '逐条录入测试点' }}
          </button>
          <template v-if="tcManual">
            <div v-for="(t, i) in e.testcases" :key="'t'+i" class="mt-2"
                 style="border:1px solid var(--border);border-radius:8px;padding:8px 10px">
              <div class="flex-between mb-1">
                <span class="text-xs text-3">测试点 #{{ i+1 }}</span>
                <button class="btn btn-sm btn-danger" @click="removeRow(e.testcases,i)">删除</button>
              </div>
              <div class="grid grid-2 gap-2">
                <textarea class="textarea mono" rows="2" v-model="t.input" placeholder="输入数据"></textarea>
                <textarea class="textarea mono" rows="2" v-model="t.output" placeholder="期望输出"></textarea>
              </div>
            </div>
            <button class="btn btn-sm mt-2" @click="addRow(e.testcases)">+ 添加测试点</button>
          </template>
        </div>
      </div>

      <!-- 右侧：判题与发布配置 -->
      <div class="editor-side">
        <div class="card card-pad mb-3">
          <div class="card-title mb-3">评测配置</div>
          <div class="field mb-3">
            <label class="label">题型</label>
            <select class="select" v-model="e.problem_type">
              <option v-for="t in [
                {k:'standard',n:'标准题'},{k:'interactive',n:'交互题'},
                {k:'function',n:'函数题'},{k:'output_only',n:'提交答案题'},{k:'choice',n:'选择题'}]"
                :key="t.k" :value="t.k">{{ t.n }}</option>
            </select>
          </div>
          <div class="field mb-3">
            <label class="label">评测方式</label>
            <select class="select" v-model="e.compare_mode">
              <option value="exact">严格比较</option>
              <option value="token">忽略空白</option>
              <option value="line">逐行比较</option>
              <option value="float">浮点比较</option>
              <option value="spj">SPJ 特判</option>
            </select>
          </div>
          <div class="grid grid-2 gap-2 mb-3">
            <div class="field"><label class="label">时间限制 (ms)</label>
              <input class="input" type="number" v-model="e.time_limit"></div>
            <div class="field"><label class="label">内存限制 (MB)</label>
              <input class="input" type="number" v-model="e.memory_limit"></div>
          </div>
          <label class="flex gap-2 items-center" style="cursor:pointer">
            <input type="checkbox" v-model="e.partial" style="flex:none">
            <span class="text-sm">OI 部分分（按通过测试点计分）</span>
          </label>
        </div>

        <!-- SPJ 评测器 -->
        <div class="card card-pad mb-3" v-if="e.compare_mode === 'spj'">
          <div class="card-title mb-2">SPJ 评测器</div>
          <div class="field mb-2"><label class="label">语言</label>
            <select class="select" v-model="e.spj_lang">
              <option value="python3">Python 3</option><option value="cpp">C++ 17</option>
            </select></div>
          <div class="field"><label class="label">评测器源码</label>
            <textarea class="textarea mono" rows="8" v-model="e.spj_code"
              placeholder="argv[1]=输入文件  argv[2]=选手输出  argv[3]=标准输出&#10;退出码 0 = AC，非 0 = WA"></textarea>
            <div class="hint-text">评测器不泄露给普通用户。</div></div>
        </div>

        <!-- 交互器 -->
        <div class="card card-pad mb-3" v-if="e.problem_type === 'interactive'">
          <div class="card-title mb-2">交互器（Interactor）</div>
          <div class="field mb-2"><label class="label">语言</label>
            <select class="select" v-model="e.interactor_lang">
              <option value="python3">Python 3</option><option value="cpp">C++ 17</option>
            </select></div>
          <div class="field"><label class="label">交互器源码</label>
            <textarea class="textarea mono" rows="10" v-model="e.interactor_code"
              placeholder="argv[1]=本测试点输入文件&#10;stdin=选手输出  stdout=写给选手的输入&#10;退出码 0 = AC，非 0 = WA"></textarea>
            <div class="hint-text">交互器与选手程序通过双向管道实时通讯，退出码 0 判 AC。</div></div>
        </div>

        <div class="card card-pad mb-3">
          <div class="card-title mb-3">发布设置</div>
          <div class="field mb-3"><label class="label">上架状态</label>
            <select class="select" v-model="e.visible" :disabled="!can('problem.publish')">
              <option :value="1">已上架（进题库）</option><option :value="0">未上架</option>
            </select></div>
          <div class="field"><label class="label">链接可见性</label>
            <select class="select" v-model="e.visibility">
              <option value="public">公开链接</option><option value="hidden">仅自己可见</option>
            </select></div>
        </div>

        <div class="card card-pad" v-if="e.id">
          <div class="card-title mb-2">审题信息</div>
          <div class="text-sm text-2">质量评分：<b>{{ e.quality || '暂无' }}</b></div>
          <div class="text-sm text-2 mt-1">AI 率：<b>{{ e.ai_rate >= 0 ? e.ai_rate + '%' : '未检测' }}</b></div>
          <a :href="'#/problem/' + e.id" class="link text-xs mt-2" style="display:inline-block">前往题目页评定 / 审题 →</a>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="card card-pad"><loading></loading></div>`,
};

/* ------------------------------ 全页比赛编辑器 ------------------------------ */
const ContestEditorView = {
  props: { id: { type: [String, Number], default: '' } },
  data() {
    return {
      loading: false, saving: false, c: null,
      picked: [],
      cp: { q: '', page: 1, results: [], total: 0, busy: false },
      meta: { rules: [], kinds: [] },
    };
  },
  async created() {
    this.meta = await Api.get('/meta').catch(() => ({}));
    if (this.id) await this.loadContest(this.id);
    else this.c = this.blank();
    await this.searchProblems();
  },
  methods: {
    blank() {
      const now = new Date(Date.now() + 3600 * 1000);
      const end = new Date(Date.now() + 5 * 3600 * 1000);
      const fmt = d => d.toISOString().slice(0, 16);
      return { title: '', description: '', start_at: fmt(now), end_at: fmt(end),
        rule: 'ACM', kind: 'private', rated: false, invite_code: '', visible: 0 };
    },
    async loadContest(id) {
      this.loading = true;
      try {
        const d = await Api.get('/contests/' + id);
        const c = d.contest || d;
        const fmt = ts => ts ? new Date(Number(ts) * 1000).toISOString().slice(0, 16) : '';
        this.c = {
          title: c.title || '', description: c.description || '',
          start_at: fmt(c.start_at), end_at: fmt(c.end_at),
          rule: c.rule || 'ACM', kind: c.kind || 'private',
          rated: !!c.rated, invite_code: c.invite_code || '', visible: c.visible ? 1 : 0,
        };
        this.picked = (d.problems || []).map(p => ({ id: p.id, code: p.code, title: p.title }));
      } catch (e) { toast(e.message, 'err'); }
      this.loading = false;
    },
    async searchProblems() {
      this.cp.busy = true;
      try {
        const qs = new URLSearchParams({ page: this.cp.page, size: 20, q: this.cp.q });
        const d = await Api.get('/problems?' + qs.toString());
        this.cp.results = d.items || [];
        this.cp.total = d.total || 0;
      } catch (e) {}
      this.cp.busy = false;
    },
    addProblem(p) {
      if (!this.picked.some(x => x.id === p.id)) this.picked.push({ id: p.id, code: p.code, title: p.title });
    },
    removeProblem(i) { this.picked.splice(i, 1); },
    moveProblem(i, dir) {
      const j = i + dir;
      if (j < 0 || j >= this.picked.length) return;
      const t = this.picked[i]; this.picked[i] = this.picked[j]; this.picked[j] = t;
    },
    async save() {
      const c = this.c;
      if (!c.title || !c.title.trim()) return toast('请填写比赛标题', 'err');
      if (!this.picked.length) return toast('请至少选择一道题目', 'err');
      const body = {
        title: c.title, description: c.description,
        start_at: Math.floor(new Date(c.start_at).getTime() / 1000),
        end_at: Math.floor(new Date(c.end_at).getTime() / 1000),
        rule: c.rule, problem_ids: this.picked.map(p => p.id),
      };
      if (this.can('contest.review')) {
        body.kind = c.kind; body.rated = c.rated ? 1 : 0;
      }
      if (c.invite_code) body.invite_code = c.invite_code;
      this.saving = true;
      try {
        let d;
        if (this.id) d = await Api.put('/contests/' + this.id, body);
        else d = await Api.post('/contests', body);
        toast('比赛已保存', 'ok');
        location.hash = '#/contest/' + (this.id || d.id);
      } catch (e) { toast(e.message, 'err'); }
      this.saving = false;
    },
  },
  template: `
  <div class="full-page editor-page" v-if="c">
    <div class="page-head editor-head">
      <div>
        <div class="text-xs text-3 mb-1"><a href="#/admin" class="link">后台管理</a> / 比赛编辑</div>
        <h1 class="page-title">{{ c.title ? '编辑比赛：' + c.title : '新建比赛' }}</h1>
      </div>
      <div class="flex gap-2">
        <a :href="c.id ? '#/contest/' + c.id : '#/admin'" class="btn btn-ghost">取消</a>
        <button class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存比赛' }}</button>
      </div>
    </div>

    <div class="editor-grid">
      <div class="editor-main">
        <div class="card card-pad mb-3">
          <div class="card-title mb-3">比赛信息</div>
          <div class="field mb-3"><label class="label">比赛标题 *</label>
            <input class="input" v-model="c.title" placeholder="例如：YMOJ 每周热身赛"></div>
          <div class="field"><label class="label">比赛说明</label>
            <textarea class="textarea" rows="6" v-model="c.description" placeholder="赛制、范围、注意事项…"></textarea></div>
        </div>

        <div class="card card-pad mb-3">
          <div class="flex-between mb-3">
            <div class="card-title">已选题目 <span class="text-3" style="font-weight:400;font-size:12px">（按顺序）</span></div>
            <span class="chip">{{ picked.length }} 题</span>
          </div>
          <div v-if="!picked.length" class="empty">从右侧题库搜索并添加题目</div>
          <div v-for="(p, i) in picked" :key="p.id" class="ce-pick-row">
            <span class="rank-pos pos-n">{{ i + 1 }}</span>
            <a :href="'#/problem/' + p.id" class="link" style="font-weight:650">{{ p.code }}</a>
            <span class="jg-target">{{ p.title }}</span>
            <div class="ml-auto flex gap-1">
              <button class="btn btn-sm btn-ghost" :disabled="i===0" @click="moveProblem(i,-1)">↑</button>
              <button class="btn btn-sm btn-ghost" :disabled="i===picked.length-1" @click="moveProblem(i,1)">↓</button>
              <button class="btn btn-sm btn-danger" @click="removeProblem(i)">移出</button>
            </div>
          </div>
        </div>
      </div>

      <div class="editor-side">
        <div class="card card-pad mb-3">
          <div class="card-title mb-3">赛制与时间</div>
          <div class="field mb-3"><label class="label">赛制</label>
            <select class="select" v-model="c.rule">
              <option value="ACM">ACM-ICPC</option><option value="OI">OI</option>
            </select></div>
          <div class="field mb-3"><label class="label">开始时间</label>
            <input class="input" type="datetime-local" v-model="c.start_at"></div>
          <div class="field mb-3"><label class="label">结束时间</label>
            <input class="input" type="datetime-local" v-model="c.end_at"></div>
          <div v-if="can('contest.review')" class="field mb-3">
            <label class="label">比赛类型</label>
            <select class="select" v-model="c.kind">
              <option value="private">个人赛</option>
              <option value="invitational">邀请赛</option>
              <option value="public">公开赛</option>
              <option value="weekly">周赛</option>
            </select></div>
          <label v-if="can('contest.review')" class="flex gap-2 items-center" style="cursor:pointer">
            <input type="checkbox" v-model="c.rated" style="flex:none">
            <span class="text-sm">计入 Rating（影响名字颜色）</span>
          </label>
        </div>

        <div class="card card-pad mb-3">
          <div class="card-title mb-3">从题库选题</div>
          <input class="input mb-2" v-model="cp.q" @input="cp.page=1;searchProblems()" placeholder="搜索题号或标题…">
          <div v-for="p in cp.results" :key="p.id" class="ce-search-row">
            <div style="min-width:0">
              <a :href="'#/problem/' + p.id" class="link text-xs" style="font-weight:650">{{ p.code }}</a>
              <div class="text-xs text-2" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{ p.title }}</div>
            </div>
            <button class="btn btn-sm" :disabled="picked.some(x=>x.id===p.id)"
                    @click="addProblem(p)">{{ picked.some(x=>x.id===p.id) ? '已选' : '+ 添加' }}</button>
          </div>
          <div v-if="!cp.results.length" class="text-xs text-3">没有匹配的题目</div>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="card card-pad"><loading></loading></div>`,
};

/* ===== js/app.js ===== */
/* ============================================================
   路由 + 根实例
   ============================================================ */
const NotFoundView = {
  template: `
    <div class="card" style="padding:60px 20px;text-align:center">
      <div style="font-size:44px;opacity:.3">404</div>
      <h2 style="margin:10px 0 6px">页面不存在</h2>
      <p class="text-2">你访问的地址没有对应的内容</p>
      <a href="#/" class="btn btn-primary mt-2">返回首页</a>
    </div>`,
};

const ROUTE_TABLE = [
  { re: /^\/$/, view: 'HomeView', nav: '/' },
  { re: /^\/problems$/, view: 'ProblemsView', nav: '/problems' },
  { re: /^\/training$/, view: 'TrainingView', nav: '/training' },
  { re: /^\/favorites$/, view: 'FavoritesView', nav: '' },
  { re: /^\/lists$/, view: 'ListsView', nav: '' },
  { re: /^\/list\/(\d+)$/, view: 'ListDetailView', param: 1, nav: '/lists' },
  { re: /^\/ability$/, view: 'AbilityView', nav: '' },
  { re: /^\/stats\/weak$/, view: 'WeakBookView', nav: '' },
  { re: /^\/contribute$/, view: 'ContributeView', nav: '/contribute' },
  { re: /^\/problem\/(\d+)$/, view: 'ProblemView', param: 1, nav: '/problems' },
  { re: /^\/submit$/, view: 'SubmitView', nav: '/submit' },
  { re: /^\/submissions$/, view: 'SubmissionsView', nav: '/submissions' },
  { re: /^\/my$/, view: 'SubmissionsView', props: { mode: 'my' }, nav: '/my' },
  // 我的作品：题目 / 比赛 / 题解集中一页。放在 /my 后面，hash 路由按顺序匹配，
  // /my/works 比 /my 长，必须显式写一条，否则会被 /my 吃掉（实际不会，但顺序靠前更稳）
  { re: /^\/my\/works$/, view: 'WorksView', nav: '/my/works' },
  { re: /^\/submission\/(\d+)$/, view: 'SubmissionView', param: 1, nav: '/submissions' },
  { re: /^\/ranking$/, view: 'RankingView', nav: '/ranking' },
  { re: /^\/rank$/, view: 'RankView', nav: '/rank' },
  { re: /^\/invest$/, view: 'InvestView', nav: '/invest' },
  { re: /^\/problem\/new$/, view: 'ProblemEditorView', nav: '' },
  { re: /^\/problem\/(\d+)\/edit$/, view: 'ProblemEditorView', param: 1, nav: '' },
  { re: /^\/contest\/new$/, view: 'ContestEditorView', nav: '' },
  { re: /^\/contest\/(\d+)\/edit$/, view: 'ContestEditorView', param: 1, nav: '' },
  { re: /^\/tags$/, view: 'TagsView', nav: '/tags' },
  { re: /^\/tag\/(\d+)$/, view: 'TagDetailView', param: 1, nav: '/tags' },
  { re: /^\/staff$/, view: 'StaffView', nav: '/staff' },
  { re: /^\/achievements$/, view: 'AchievementsView', nav: '/achievements' },
  { re: /^\/preferences$/, view: 'PreferencesView', nav: '' },
  { re: /^\/contests$/, view: 'ContestsView', nav: '/contests' },
  { re: /^\/contest\/(\d+)$/, view: 'ContestView', param: 1, nav: '/contests' },
  { re: /^\/discuss$/, view: 'DiscussView', nav: '/discuss' },
  { re: /^\/post\/(\d+)$/, view: 'PostView', param: 1, nav: '/discuss' },
  { re: /^\/solution\/(\d+)$/, view: 'SolutionView', param: 1, nav: '/discuss' },
  { re: /^\/judgement$/, view: 'JudgementView', nav: '/judgement' },
  { re: /^\/tickets$/, view: 'TicketsView', nav: '/tickets' },
  { re: /^\/ticket\/(\d+)$/, view: 'TicketView', param: 1, nav: '/tickets' },
  { re: /^\/messages$/, view: 'MessagesView', nav: '/messages' },
  { re: /^\/messages\/(\d+)$/, view: 'MessagesView', param: 1, nav: '/messages' },
  // 申诉页：被封用户唯一的可用页面，nav 留空（顶栏不能有依赖其他接口的导航）
  { re: /^\/appeal$/, view: 'AppealView', props: { mode: 'mine' }, nav: '' },
  { re: /^\/appeals$/, view: 'AppealView', props: { mode: 'queue' }, nav: '' },
  { re: /^\/user\/(\d+)$/, view: 'UserView', param: 1, nav: '' },
  { re: /^\/settings$/, view: 'SettingsView', nav: '' },
  { re: /^\/admin$/, view: 'AdminView', nav: '' },
  // 合规三页：关于 / 隐私 / 用户协议。nav 留空——它们不在顶栏导航里，
  // 入口在页脚，避免顶栏越加越长。
  { re: /^\/about$/, view: 'AboutView', nav: '' },
  { re: /^\/privacy$/, view: 'PrivacyView', nav: '' },
  { re: /^\/terms$/, view: 'TermsView', nav: '' },
];

const VIEWS = {
  HomeView, ProblemsView, ContributeView, ProblemView, SubmitView, SubmissionsView, SubmissionView,
  TrainingView, FavoritesView, ListsView, ListDetailView, AbilityView, WeakBookView,
  RankingView, ContestsView, ContestView, DiscussView, PostView, SolutionView,
  RankView, JudgementView,
  TagsView, TagDetailView, StaffView, AchievementsView, PreferencesView,
  InvestView, ProblemEditorView, ContestEditorView,
  AppealView, WorksView,
  TicketsView, TicketView, MessagesView,
  UserView, SettingsView, AdminView, NotFoundView,
  AboutView, PrivacyView, TermsView,
};

function parseRoute() {
  const raw = decodeURIComponent((location.hash || '#/').replace(/^#/, ''));
  const path = raw.split('?')[0] || '/';
  for (const r of ROUTE_TABLE) {
    const m = path.match(r.re);
    if (m) {
      const props = Object.assign({}, r.props || {});
      if (r.param) props.id = m[r.param];
      return { view: VIEWS[r.view], props, path, nav: r.nav, key: path };
    }
  }
  return { view: VIEWS.NotFoundView, props: {}, path, nav: '', key: path };
}

const App = {
  data() {
    return {
      route: parseRoute(),
      navItems: [
        { path: '/', label: '首页' },
        { path: '/problems', label: '题库' },
        { path: '/training', label: '训练' },
        { path: '/contests', label: '比赛' },
        { path: '/rank', label: 'Rating' },
        { path: '/invest', label: '投资', auth: true },
        { path: '/ranking', label: '排行' },
        { path: '/tags', label: '标签' },
        { path: '/achievements', label: '成就' },
        { path: '/staff', label: '管理组' },
        { path: '/judgement', label: '陶片放逐' },
        { path: '/discuss', label: '讨论' },
        { path: '/tickets', label: '工单' },
        { path: '/messages', label: '私信', auth: true },
        { path: '/submit', label: '提交代码', auth: true },
        { path: '/my', label: '我的提交', auth: true },
        { path: '/my/works', label: '我的作品', auth: true },
        { path: '/ability', label: '能力面板', auth: true },
        { path: '/favorites', label: '我的收藏', auth: true },
        { path: '/lists', label: '我的题单', auth: true },
        { path: '/contribute', label: '投稿中心' },
        { path: '/appeal', label: '账号申诉', auth: true },
        { path: '/settings', label: '账号设置', auth: true },
        { path: '/preferences', label: '偏好设置', auth: true },
      ],
      theme: store.theme,
      railOpen: LS.get('oj_rail_open') !== '0',
      menuOpen: false,
      authMode: 'login',
      authModal: false,
      authForm: { username: '', password: '', password2: '', email: '', code: '', captcha: '' },
      authError: '',
      authLoading: false,
      showTerms: false,
      // 注册规则由服务端下发：没配发信邮箱时不必填验证码，配了就必须填
      regPolicy: { need_email: true, need_code: false, need_captcha: true, mail_ready: false },
      capReg: { id: '', img: '' },
      capLogin: { id: '', img: '' },
      loginNeedCaptcha: false,
      codeCd: 0,
      sendingCode: false,
      notifOpen: false,
      // 赞助入口由服务端下发：url 为空就完全不渲染。
      // 默认「没有」，所以要显式给初始值，别让模板读到 undefined。
      sponsor: { url: '', text: '' },
    };
  },
  computed: {
    user() { return store.user; },
    toasts() { return store.toasts; },
    currentView() { return this.route.view; },
    routeKey() { return this.route.key; },
    notifUnread() { return notif.unread; },
    notifItems() { return notif.items; },
    // 被封号：全站只剩申诉页，顶栏跟着收窄，别让人点到一堆 403
    banned() { return !!(this.user && this.user.banned); },
  },
  mounted() {
    window.addEventListener('hashchange', () => {
      // 管理后台已独立成 admin.html；旧的 #/admin 书签自动带过去
      if (/^#\/admin(\?|$)/.test(location.hash || '')) {
        location.href = 'admin.html' + (location.hash || '');
        return;
      }
      this.route = parseRoute();
      this.menuOpen = false;
      // 每次切页顺手刷一次未读数：比常驻 setInterval 省电，也不会让测试进程退不出去
      if (store.user) loadNotifications();
      window.scrollTo({ top: 0 });
    });
    document.addEventListener('click', () => { this.menuOpen = false; });
    // 未登录页面（工单等）里点"登录"时统一唤起登录框
    window.addEventListener('oj-login', () => this.openAuth('login'));

    // 赞助入口（默认关闭）：只在管理员配了链接时才出现。
    // 取不到就当没有，绝不影响页面其余部分。
    Api.get('/meta').then(m => {
      if (m && m.sponsor && m.sponsor.url) this.sponsor = m.sponsor;
    }).catch(() => {});

    // 链接直达：?theme=dark 预览主题，?login=1 直接弹登录框
    const qs = location.search || '';
    const tm = /[?&]theme=(dark|light)/.exec(qs);
    if (tm) {
      this.theme = tm[1];
      this.applyTheme(this.theme);
    }
    this.applyTheme(this.theme);
    // 直达旧后台书签（index.html#/admin）时直接转到独立后台页
    if (/^#\/admin(\?|$)/.test(location.hash || '')) {
      location.href = 'admin.html' + (location.hash || '');
      return;
    }
    this.bootstrap();
    if (/[?&]login=1/.test(qs)) this.openAuth('login');
    // 通知：登录后拉一次，之后靠切页 / 点铃铛刷新
    this.$watch('user', u => { if (u) loadNotifications(); else { notif.unread = 0; notif.items = []; } },
      { immediate: true });
    this.$watch('railOpen', v => LS.set('oj_rail_open', v ? '1' : '0'));
    // 注册规则（要邮箱 / 要打码）只在真的打开注册框时才需要，
    // 以前每次进站都白拉一次 policy + 一张验证码图，白白多两个往返。
  },
  methods: {
    avatarStyle,
    nameClass,
    isActive(path) {
      if (path === '/') return this.route.path === '/';
      return this.route.nav === path;
    },
    railIcon(path) {
      // 左侧窄栏的线性图标，统一 20×20、currentColor
      const s = (inner) => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
      const M = {
        '/': s('<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9.5 20v-5.5h5V20"/>'),
        '/problems': s('<path d="M4 5.5h16v13H4z"/><path d="M8 9h8M8 12.5h8M8 16h5"/>'),
        '/training': s('<path d="M4 18 9 13l4 3 7-8"/><path d="M16 8h4v4"/>'),
        '/contests': s('<path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/><path d="M12 13v4M8.5 20h7"/>'),
        '/rank': s('<path d="M12 3 14.8 8.7 21 9.6l-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>'),
        '/invest': s('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/><path d="M3 21h18"/>'),
        '/ranking': s('<path d="M4 20V11M10 20V5M16 20v-7M22 20H2"/>'),
        '/tags': s('<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V4h9l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>'),
        '/achievements': s('<circle cx="12" cy="9" r="6"/><path d="M8.5 14.5 7 21l5-2.5L17 21l-1.5-6.5"/>'),
        '/staff': s('<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1"/><path d="M17 11a3 3 0 1 0-1-5.8M17 14a5 5 0 0 1 4 5v1"/>'),
        '/preferences': s('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-3v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-2-2 .1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3v-3h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3h3v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 2 2-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21v3h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
        '/judgement': s('<path d="M12 3v18M5 7h14"/><path d="M6 7l-3 7h6zM18 7l-3 7h6z"/>'),
        '/discuss': s('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>'),
        '/tickets': s('<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z"/><path d="M12 6v12"/>'),
        '/messages': s('<path d="M4 5h16v12H8l-4 3z"/><path d="M8 10h8M8 13h5"/>'),
        '/appeal': s('<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>'),
        'theme': s('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
      };
      return M[path] || M['/'];
    },
    applyTheme(t) {
      document.documentElement.setAttribute('data-theme', t);
      store.theme = t;
      LS.set('oj_theme', t);
    },
    /* 把账号偏好即时应用到界面：主题、字号、代码字号、缩进、侧栏 */
    applyPrefs(p) {
      if (!p) return;
      const t = p.theme === 'system'
        ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : (p.theme || 'light');
      this.applyTheme(t);
      this.railOpen = !!p.rail_open;
      const root = document.documentElement;
      root.style.setProperty('--prefs-font', (p.font_size || 14) + 'px');
      root.style.setProperty('--prefs-code-font', (p.editor_font_size || 14) + 'px');
      root.style.setProperty('--prefs-tab', (p.editor_tab || 4) + 'ch');
      root.style.setProperty('--prefs-wrap', p.editor_wrap ? 'pre-wrap' : 'pre');
      if (p.default_lang) LS.set('oj_lang', p.default_lang);
    },
    toggleTheme() {
      this.theme = this.theme === 'light' ? 'dark' : 'light';
      this.applyTheme(this.theme);
    },
    async bootstrap() {
      // 首屏预取已经拿过 /auth/me 就直接用，省掉一次往返 + 避免闪"未登录"
      const pre = window.__BOOT__ && window.__BOOT__['/api/auth/me'];
      if (pre && pre.user) {
        store.user = pre.user;
        this.applyPrefs(pre.user.preferences);
        store.ready = true;
        return;
      }
      if (Api.token) {
        try {
          const d = await Api.get('/auth/me');
          store.user = d.user;
          this.applyPrefs(d.user.preferences);
        } catch (e) {
          Api.clearToken();
        }
      }
      store.ready = true;
    },
    openAuth(mode) {
      this.authMode = mode;
      this.authModal = true;
      this.authError = '';
      this.authLoading = false;
      this.loginNeedCaptcha = false;
      this.authForm = { username: '', password: '', password2: '', email: '', code: '', captcha: '' };
      document.addEventListener('keydown', this.escClose);
      if (mode === 'register') this.loadPolicy();
      this.$nextTick(() => {
        const el = document.querySelector('.auth-main input');
        if (el) el.focus();
      });
    },
    switchAuth(mode) {
      this.authMode = mode;
      this.authError = '';
      this.authForm.password = '';
      this.authForm.password2 = '';
      this.authForm.captcha = '';
      this.loginNeedCaptcha = false;
      if (mode === 'register') this.loadPolicy();
    },
    async loadPolicy() {
      try {
        this.regPolicy = await Api.get('/auth/policy');
      } catch (e) { /* 拿不到就按默认的「要邮箱、要打码」走，服务端还会再校验 */ }
      if (this.regPolicy.need_captcha) this.refreshCaptcha('register');
    },
    async refreshCaptcha(scope) {
      try {
        const d = await Api.get('/auth/captcha?scope=' + scope);
        // img 是一张 PNG 的 data URI：位图里没有字符，F12 也读不出答案
        if (scope === 'login') this.capLogin = { id: d.id, img: d.img };
        else this.capReg = { id: d.id, img: d.img };
      } catch (e) { /* 验证码拉不到时让用户点图重试 */ }
    },
    /* 发送注册邮箱验证码：先过图形验证码，再走服务端的 60 秒冷却 */
    async sendCode() {
      if (this.sendingCode || this.codeCd > 0) return;
      const email = (this.authForm.email || '').trim();
      if (!email) { this.authError = '请先填写邮箱'; return; }
      this.sendingCode = true;
      this.authError = '';
      try {
        const d = await Api.post('/auth/send-code', {
          email, captcha_id: this.capReg.id, captcha: this.authForm.captcha,
        });
        toast(d.hint || '验证码已发送', 'ok');
        this.authForm.captcha = '';
        this.codeCd = d.cooldown || 60;
        clearInterval(this.codeTimer);
        this.codeTimer = setInterval(() => {
          this.codeCd -= 1;
          if (this.codeCd <= 0) clearInterval(this.codeTimer);
        }, 1000);
        this.refreshCaptcha('register');
      } catch (e) {
        this.authError = e.message;
        this.authForm.captcha = '';
        this.refreshCaptcha('register');
      }
      this.sendingCode = false;
    },
    closeAuth() {
      this.authModal = false;
      this.authError = '';
      document.removeEventListener('keydown', this.escClose);
    },
    openTerms() {
      this.showTerms = true;
      document.addEventListener('keydown', this.escClose);
    },
    closeTerms() {
      this.showTerms = false;
      document.removeEventListener('keydown', this.escClose);
    },
    escClose(e) {
      if (e.key === 'Escape') {
        if (this.showTerms) { this.showTerms = false; return; }
        this.closeAuth();
      }
    },
    async doAuth() {
      if (this.authLoading) return;
      const f = this.authForm;
      const isLogin = this.authMode === 'login';
      if (!f.username.trim()) { this.authError = '请输入用户名'; return; }
      if (!f.password) { this.authError = '请输入密码'; return; }
      if (!isLogin) {
        // 与后端 check_password_strength 的口径保持一致，否则前端放行、后端 400，
        // 用户只会看到一句莫名其妙的报错
        if (f.password.length < 8) { this.authError = '密码至少 8 位'; return; }
        if (!(/[0-9]/.test(f.password) && /[A-Za-z]/.test(f.password))
            && f.password.length < 16) {
          this.authError = '密码请至少包含字母和数字（或长于 16 位）'; return;
        }
        if (f.password !== f.password2) { this.authError = '两次输入的密码不一致'; return; }
        if (this.regPolicy.need_email && !f.email.trim()) { this.authError = '请填写邮箱'; return; }
        if (this.regPolicy.need_code && !f.code.trim()) { this.authError = '请填写邮箱验证码'; return; }
        if (this.regPolicy.need_captcha && !f.captcha.trim()) { this.authError = '请填写图形验证码'; return; }
      }
      this.authLoading = true;
      this.authError = '';
      try {
        let d;
        if (isLogin) {
          const body = { username: f.username.trim(), password: f.password };
          if (this.loginNeedCaptcha) {
            body.captcha_id = this.capLogin.id;
            body.captcha = f.captcha;
          }
          d = await Api.post('/auth/login', body);
        } else {
          d = await Api.post('/auth/register', {
            username: f.username.trim(), password: f.password, email: f.email.trim(),
            code: f.code.trim(),
            captcha_id: this.capReg.id, captcha: f.captcha,
          });
        }
        Api.setToken(d.token);
        store.user = d.user;
        this.applyPrefs(d.user.preferences);
        this.authModal = false;
        document.removeEventListener('keydown', this.escClose);
        toast(isLogin ? '欢迎回来，' + (d.user.nickname || d.user.username) : '注册成功，开始你的第一道题', 'ok');
        this.route = parseRoute();
      } catch (e) {
        this.authError = e.message;
        // 服务端要求补验证码（错了几次 / 撞库防护），或本次就带了验证码但输错了
        if (!isLogin && (e.data && e.data.need_captcha !== undefined || this.regPolicy.need_captcha)) {
          f.captcha = '';
          this.refreshCaptcha('register');
        }
        if (isLogin && e.data && e.data.need_captcha) {
          this.loginNeedCaptcha = true;
          f.captcha = '';
          this.refreshCaptcha('login');
        }
      }
      this.authLoading = false;
    },
    toggleNotif() {
      this.notifOpen = !this.notifOpen;
      if (this.notifOpen) loadNotifications();
    },
    /* 分享本站：复制带 sharecode 的完整地址。没剪贴板权限（http / 旧浏览器）
       时退回 execCommand，两条路都失败才提示手动复制。 */
    copyShare() {
      const url = location.href;
      const done = () => toast('分享链接已复制，发给同学就能一起刷题', 'ok');
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) done();
        else toast('复制失败，请手动复制地址栏链接', 'err');
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(fallback);
      } else {
        fallback();
      }
    },
    async openNotif(n) {
      this.notifOpen = false;
      if (!n.read_at) await markNotificationsRead([n.id]);
      if (n.link) location.hash = n.link.replace(/^#/, '');
    },
    async readAllNotif() {
      await markNotificationsRead();
      toast('已全部标记为已读');
    },
    fmtNotifTime(ts) {
      const diff = Math.max(0, Date.now() / 1000 - ts);
      if (diff < 60) return '刚刚';
      if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
      if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
      return Math.floor(diff / 86400) + ' 天前';
    },
    logout() {
      Api.clearToken();
      store.user = null;
      this.menuOpen = false;
      toast('已退出登录');
      this.route = parseRoute();
    },
    /* 导航栏下拉的「更换头像」：点一下直接开文件选择框，不用先跳到账号设置。
       头像被管理员停用时只提示，不弹选择框——省得用户选完图才被拒。 */
    pickAvatar() {
      this.menuOpen = false;
      if (!store.user) return;
      if (store.user.avatar_locked) {
        return toast('管理员已停用你的头像功能，如有疑问请提交工单', 'err');
      }
      if (this.$refs.avatarInput) this.$refs.avatarInput.click();
    },
    onAvatarFile(ev) {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      cropAvatarFile(file, async (dataUrl) => {
        try {
          const d = await Api.post('/auth/avatar', { data: dataUrl });
          store.user = d.user;
          toast('头像已更新', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      });
    },
  },
};

const app = createApp(App);

/* 全局注入 store，让所有视图都能读取登录态 */
app.mixin({
  computed: {
    store() { return store; },
  },
  methods: {
    // 角色名与权限判断放进全局 methods，模板里可直接 roleName(u.role) / can('post.delete')
    roleName,
    can: canPerm,
    canAdmin,
    // 常量表也走全局：模板表达式的作用域链在部分环境（如测试挂载）里看不到脚本级 const
    compareModeName(m) { return COMPARE_MODE_NAME[m] || m || '严格比较'; },
    problemTypeName(m) { return PROBLEM_TYPE_NAME[m] || m || '标准题'; },
    contestRuleName(m) { return CONTEST_RULE_NAME[m] || m || 'ACM 赛制'; },
    contestKindName(m) { return CONTEST_KIND_NAME[m] || m || '公开赛'; },
    diffOrder() { return DIFF_ORDER; },
  },
});

const GLOBAL_COMPONENTS = {
  StatusBadge, DiffTag, Pager, Avatar, AvatarPick, UName, MdView, CodeEditor, Sparkline, Donut, Heatmap, Modal, Loading,
  DataPackage, TagPill, TagPanel, ReviewPanel,
};
Object.keys(GLOBAL_COMPONENTS).forEach(k => app.component(k, GLOBAL_COMPONENTS[k]));
// 模板里写的是 <uname>，Vue 只会按 'uname' 去找，不会把 'UName' 匹配过来
app.component('uname', UName);

// 独立后台页 admin.html 也会加载本 bundle，只在存在前台挂载点时挂载
if (document.getElementById('app')) app.mount('#app');

/* ===== js/admin-app.js ===== */
/* ============================================================
   独立后台页（admin.html）：洛谷式独立管理界面，自带「返回前台 / 退出登录」
   复用 app.bundle.js 里的 Api / store / TABS / AdminView，不重复实现管理逻辑。
   ============================================================ */
const AdminShell = {
  data() {
    return {
      ready: false,
      tab: 'problems',
      theme: store.theme || 'light',
    };
  },
  computed: {
    user() { return store.user; },
    tabs() {
      return (typeof TABS !== 'undefined' ? TABS : []).filter(t => this.can(t.perm));
    },
    canEnter() {
      if (!this.user || this.user.banned) return false;
      return canAdmin();
    },
  },
  async created() {
    const m = /[?&]tab=([a-z]+)/.exec(location.hash || '');
    if (m && typeof TABS !== 'undefined' && TABS.some(t => t.key === m[1])) this.tab = m[1];
    // 与前台共用同一份 token 与登录态（首屏预热可能已经拿过 /auth/me）
    const pre = window.__BOOT__ && window.__BOOT__['/api/auth/me'];
    if (pre && pre.user) store.user = pre.user;
    else if (Api.token) {
      try { store.user = (await Api.get('/auth/me')).user; }
      catch (e) { Api.clearToken(); }
    }
    store.ready = true;
    this.ready = true;
    if (this.canEnter && !this.tabs.some(t => t.key === this.tab) && this.tabs.length) {
      this.tab = this.tabs[0].key;
    }
    this.applyTheme();
  },
  mounted() {
    window.addEventListener('hashchange', () => {
      const m = /[?&]tab=([a-z]+)/.exec(location.hash || '');
      if (m && typeof TABS !== 'undefined' && TABS.some(t => t.key === m[1])) {
        this.tab = m[1];
        return;
      }
      // 后台里点「编辑题目 / 查看提交 / 工单详情」等前台链接时，回到前台全页视图
      if (!/^#\/admin/.test(location.hash || '#/admin')) {
        location.href = 'index.html' + (location.hash || '#/');
      }
    });
    document.documentElement.setAttribute('data-theme', this.theme);
  },
  methods: {
    can: canPerm,
    go(key) {
      this.tab = key;
      location.hash = '#/admin?tab=' + key;
    },
    applyTheme() {
      document.documentElement.setAttribute('data-theme', this.theme);
      LS.set('oj_theme', this.theme);
      store.theme = this.theme;
    },
    toggleTheme() {
      this.theme = this.theme === 'light' ? 'dark' : 'light';
      this.applyTheme();
    },
    logout() {
      Api.clearToken();
      store.user = null;
      location.href = 'index.html#/';
    },
  },
  template: `
  <div class="admin-shell">
    <header class="admin-top">
      <div class="admin-top-inner">
        <a href="index.html#/" class="admin-brand">
          <span class="admin-brand-mark">
            <svg width="18" height="18" viewBox="0 0 19 19" fill="none" aria-hidden="true">
              <path d="M6.6 4.4 2.9 9.5l3.7 5.1M12.4 4.4l3.7 5.1-3.7 5.1"
                    stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="9.5" cy="9.5" r="1.55" fill="#fff"/>
            </svg>
          </span>
          <b>YMOJ</b><span class="admin-brand-sub">管理后台</span>
        </a>
        <div class="admin-top-ops">
          <span v-if="user" class="admin-who">{{ user.nickname || user.username }}</span>
          <button class="btn btn-sm" @click="toggleTheme" :title="'切换主题'">
            {{ theme === 'light' ? '☾ 暗色' : '☀ 亮色' }}
          </button>
          <a href="index.html#/" class="btn btn-sm">← 返回前台</a>
          <button v-if="user" class="btn btn-sm btn-danger" @click="logout">退出登录</button>
        </div>
      </div>
    </header>
    <div class="admin-body">
      <aside class="admin-side" aria-label="后台管理导航">
        <div class="admin-side-title">管理导航</div>
        <button v-for="t in tabs" :key="t.key" class="admin-nav" :class="{ on: tab === t.key }"
                @click="go(t.key)">{{ t.label }}</button>
        <div class="admin-side-foot">YMOJ 管理控制台</div>
      </aside>
      <main class="admin-main">
        <div v-if="!ready" class="card card-pad"><div class="empty">正在加载…</div></div>
        <div v-else-if="!canEnter" class="card card-pad">
          <div class="empty" style="padding:52px 12px">
            <h2 style="margin:0 0 8px">需要管理员权限</h2>
            <p class="text-2">请用管理员账号登录后再进入后台管理。</p>
            <a href="index.html#/" class="btn btn-primary mt-2">返回前台</a>
          </div>
        </div>
        <admin-view v-else :embedded="true" :initial-tab="tab"></admin-view>
      </main>
    </div>
  </div>`,
};

const adminApp = createApp(AdminShell);
adminApp.component('admin-view', AdminView);
adminApp.mixin({
  computed: {
    store() { return store; },
  },
  methods: {
    roleName,
    can: canPerm,
    canAdmin,
    compareModeName(m) { return COMPARE_MODE_NAME[m] || m || '严格比较'; },
    problemTypeName(m) { return PROBLEM_TYPE_NAME[m] || m || '标准题'; },
    contestRuleName(m) { return CONTEST_RULE_NAME[m] || m || 'ACM 赛制'; },
    contestKindName(m) { return CONTEST_KIND_NAME[m] || m || '公开赛'; },
    diffOrder() { return DIFF_ORDER; },
  },
});
Object.keys(GLOBAL_COMPONENTS || {}).forEach(k => adminApp.component(k, GLOBAL_COMPONENTS[k]));
adminApp.component('uname', UName);
adminApp.mount('#admin-app');
