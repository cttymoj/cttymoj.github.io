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
