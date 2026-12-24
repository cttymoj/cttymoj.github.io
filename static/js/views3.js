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
      <!-- 段位卡 -->
      <div class="card card-pad mb-3" style="background:linear-gradient(120deg,var(--bg-2),var(--bg-1))">
        <div class="flex-between" style="flex-wrap:wrap;gap:12px">
          <div>
            <div class="text-2">当前段位</div>
            <div style="font-size:30px;font-weight:800;color:var(--brand)">{{ d.rank }}</div>
            <div class="text-2 mt-1">已解决 <b class="num">{{ d.solved }}</b> 题 · 提交 {{ d.submissions }} 次 · 通过率 {{ d.pass_rate }}%</div>
          </div>
          <div v-if="d.next_rank" style="min-width:220px">
            <div class="text-2 mb-1">距下一段位「{{ d.next_rank }}」还差 {{ d.rank_progress }}%</div>
            <div class="bar-track" style="height:10px"><div class="bar-fill" :style="{width: d.rank_progress + '%'}"></div></div>
          </div>
          <div v-else class="chip active">已达最高段位 🏆</div>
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
