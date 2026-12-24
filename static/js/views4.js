/* ============================================================
   段位系统
   - RankView：个人段位卡 / 段位榜 / 升级规则
   ============================================================ */

/* 段位徽章：大段位配色 + 小级（I/II/III） */
const TierBadge = {
  props: { tier: { type: Object, required: true }, size: { type: String, default: '' } },
  template: `<span class="tier-badge" :class="['tier-' + tier.key, size === 'lg' ? 'tier-lg' : '']">
    <span class="tier-name">{{ tier.name }}</span>
    <span class="tier-level">{{ tier.level }}</span>
  </span>`,
};

const RankView = {
  components: { TierBadge },
  data() {
    return { loading: true, me: null, board: null, rules: null, tab: 'board', err: '' };
  },
  computed: {
    myPos() {
      if (!this.me || !this.board) return null;
      return this.board.items.find(x => x.user_id === this.me.user_id) || null;
    },
  },
  created() { this.load(); },
  methods: {
    async load() {
      this.loading = true;
      // 三个接口互不依赖，并发拿：段位榜是公开的，未登录也能看
      const jobs = [
        Api.get('/rank/rules').then(d => { this.rules = d; }).catch(() => {}),
        Api.get('/rank/leaderboard?limit=30').then(d => { this.board = d; }).catch(e => { this.err = e.message; }),
        store.user ? Api.get('/rank/me').then(d => { this.me = d; }).catch(() => {}) : Promise.resolve(),
      ];
      await Promise.all(jobs);
      this.loading = false;
    },
    tierOf(it) { return it.tier || { name: '青铜', level: 'III', key: 'bronze' }; },
    ratingBar(it) {
      const t = this.tierOf(it);
      return (t.progress || 0) + '%';
    },
  },
  template: `
    <div class="page-head">
      <div>
        <h1>段位</h1>
        <p class="text-2">段位分只看你 AC 过的题目难度——同一道题只算一次，刷水题不涨分。</p>
      </div>
      <a href="#/training" class="btn btn-ghost btn-sm">去训练提升 →</a>
    </div>

    <div v-if="loading"><loading></loading></div>
    <template v-else>
      <div v-if="err" class="notice notice-warn">{{ err }}</div>

      <!-- 我的段位 -->
      <div v-if="me" class="rank-hero card">
        <div class="rank-hero-left">
          <tier-badge :tier="me.tier" size="lg"></tier-badge>
          <div class="rank-rating">
            <div class="num big">{{ me.rating }}</div>
            <div class="text-3">段位分</div>
          </div>
        </div>
        <div class="rank-hero-right">
          <div class="flex-between mb-1">
            <span class="text-2">
              当前 <b>{{ me.tier.name }}{{ me.tier.level }}</b>
              <template v-if="me.tier.next_name">· 距 {{ me.tier.next_name }} 还差 <b>{{ me.tier.to_next }}</b> 分</template>
              <template v-else>· 已封顶</template>
            </span>
            <span class="text-3">全站第 <b>{{ me.position }}</b> / {{ me.total }} 名</span>
          </div>
          <div class="bar-track rank-bar"><div class="bar-fill" :style="{width: me.tier.progress + '%'}"></div></div>
          <div class="rank-nums">
            <span>已通过 <b>{{ me.solved }}</b> 题</span>
            <span>段位分 <b>{{ me.rating }}</b></span>
            <span>名次 <b>{{ me.position }}</b></span>
          </div>
        </div>
      </div>
      <div v-else-if="!store.user" class="card card-pad rank-login-hint">
        <div style="font-size:34px;opacity:.35">🎖</div>
        <div>
          <h3 style="margin:0 0 4px">登录后查看你的段位</h3>
          <p class="text-2" style="margin:0">AC 的每道题都会按难度折算段位分，青铜到王者共 7 个大段位。</p>
        </div>
        <button class="btn btn-primary" @click="$root.openAuth('login')">登录 / 注册</button>
      </div>

      <!-- 得分明细 -->
      <div v-if="me && me.breakdown" class="card card-pad mt-3">
        <div class="card-head"><div class="card-title">段位分构成</div></div>
        <div class="rank-breakdown">
          <div class="rank-bd-row" v-for="b in me.breakdown" :key="b.difficulty">
            <span class="rank-bd-name">{{ b.difficulty }}</span>
            <span class="text-3">×{{ b.weight }} 分/题</span>
            <div class="bar-track"><div class="bar-fill" :style="{width: (me.rating ? Math.max(2, Math.round(b.score / me.rating * 100)) : 0) + '%'}"></div></div>
            <span class="text-2" style="text-align:right">{{ b.solved }} 题 · {{ b.score }}</span>
          </div>
        </div>
      </div>

      <!-- 段位榜 -->
      <div class="card card-pad mt-3">
        <div class="card-head">
          <div class="card-title">段位榜</div>
          <span v-if="board && board.total < 5" class="text-3">
            目前 {{ board.total }} 人上榜 · 做一道题就能登榜
          </span>
          <span v-else-if="board" class="text-3">{{ board.total }} 人上榜 · 每 2 分钟刷新</span>
        </div>
        <div v-if="!board || !board.items.length" class="empty">还没有人产生段位分，去做一道题吧</div>
        <div v-else class="rank-list">
          <a v-for="it in board.items" :key="it.user_id" :href="'#/user/' + it.user_id"
             class="rank-row" :class="{ me: me && it.user_id === me.user_id }">
            <span class="rank-pos" :class="'pos-' + (it.position <= 3 ? it.position : 'n')">{{ it.position }}</span>
            <avatar :name="it.nickname || it.username" size="sm" :src="it.avatar"></avatar>
            <span class="rank-name">{{ it.nickname || it.username }}</span>
            <tier-badge :tier="tierOf(it)"></tier-badge>
            <span class="rank-solved text-3">{{ it.solved }} 题</span>
            <span class="rank-score num">{{ it.rating }}</span>
          </a>
        </div>
      </div>

      <!-- 规则 -->
      <div class="card card-pad mt-3">
        <div class="card-head"><div class="card-title">段位规则</div></div>
        <div class="rank-rules">
          <div class="rank-tier-scale">
            <div v-for="t in (rules ? rules.tiers : [])" :key="t.key" class="rank-scale-item">
              <span class="tier-dot" :class="'tier-' + t.key"></span>
              <span>{{ t.name }}</span>
              <span class="text-3">{{ t.floor }}+</span>
            </div>
          </div>
          <div class="rank-weight-list">
            <span v-for="w in (rules ? rules.weights : [])" :key="w.difficulty" class="chip">
              {{ w.difficulty }} <b>+{{ w.weight }}</b>
            </span>
          </div>
          <p class="text-2" style="margin:10px 0 0">{{ rules ? rules.note : '' }}</p>
        </div>
      </div>
    </template>`,
};
