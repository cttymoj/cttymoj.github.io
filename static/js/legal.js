/* ============================================================
   关于 / 隐私政策 / 用户协议
   ------------------------------------------------------------
   这三个页面是「公益站」的合规底座，不是装饰。定位说明白、数据规则写清楚，
   将来无论谁看到这个站、或者有人来问，都有据可依。

   写作口径（改动前请先读）：
     * 本站是「免费开放的算法练习平台」，不收费、无广告、无会员；
     * 不用「公益组织」「基金会」「募捐」这类词——那些在中国法下有特定含义，
       个人未经登记不能使用；
     * 不用「付费」「订阅」「解锁」这类经营行为词汇；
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
      sub="一个免费开放、非营利性质的算法练习平台"></legal-head>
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
        <p><b>非营利。</b>本站不销售任何商品或服务，不提供会员、订阅或付费解锁。</p>
        <p><b>由个人业余维护。</b>它不是企业产品，没有客服团队，也没有商业承诺。</p>
      </div>
      <p class="text-3 text-sm" style="margin-top:10px">
        说明：本站不使用「公益组织」「基金会」等称谓。在中国法律下，这些名称有特定的登记要求；
        本站只是一个人维护的免费学习项目，严格遵守这一区分。
      </p>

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
        YMOJ 是一个<b>免费、非营利</b>的算法练习与在线评测平台，由个人业余维护。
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
