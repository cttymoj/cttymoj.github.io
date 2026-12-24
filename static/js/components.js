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
