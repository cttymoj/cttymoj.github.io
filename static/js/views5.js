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
