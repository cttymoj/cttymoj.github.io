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
