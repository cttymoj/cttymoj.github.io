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
