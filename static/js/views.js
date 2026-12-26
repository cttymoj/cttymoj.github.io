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
