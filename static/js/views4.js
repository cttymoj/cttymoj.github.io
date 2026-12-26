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
