import type { ModuleManifest } from '@hlw/contracts'

/**
 * 八字频道：四柱排盘 + 解读盘面 + 大运流年。
 *
 * <p><b>页面在模块内</b>：`component` 指向本模块的 `ui/pages/index.vue`，与账户模块同构。
 * 导航、布局、路由装配都由清单驱动，新增频道只需在这一层登记。</p>
 *
 * <p><b>`stage: 'ready'`</b>：本门已经有可用的排盘页，不再是占位壳。
 * 侧栏曾据此标「建设中」，那行小字已经撤掉，但这个字段仍然记录
 * 「这一门到底能不能用」——将来做频道总览时要用，不要因为一时没人读就删。</p>
 *
 * <p><b>免授权可见</b>由部署期配置控制（`public/config.json` 的 `publicModules`）：
 * 排盘是纯前端计算，不该因为后端菜单还没配就整页消失。</p>
 */
const manifest: ModuleManifest = {
  name: 'bazi',
  routes: [
    {
      path: '/bazi',
      name: 'Bazi',
      component: () => import('./ui/pages/index.vue'),
      meta: {
        title: '八字',
        // 与会员端 /miniapp/menu/list 的 code 对齐：运营停用「八字」菜单，本频道随之消失
        accessCode: 'bazi',
        portal: true,
        portalNav: true,
        art: 'bazi',
        summary: '以出生时刻的四柱干支与五行分布，推演命局的结构与走势。',
        order: 1,
        stage: 'ready',
      },
    },
    {
      /**
       * AI 解读页。
       *
       * <p>与排盘页分开而不是内嵌面板：解读会持续流式输出、还能继续追问，
       * 挤在表单下方会让「盘面」和「长篇回答」争夺同一屏，滚到底才知道盘在哪。
       * 四个术数模块都是这个结构（/ziwei/chat、/qimen/chat…），八字沿用同一套。</p>
       */
      path: '/bazi/chat',
      name: 'BaziChat',
      component: () => import('./ui/pages/chat.vue'),
      meta: {
        title: '八字 · AI 解读',
        // 与排盘页同一个授权码：能看盘就能解读，不额外增加授权负担
        accessCode: 'bazi',
        portal: true,
        portalSide: true,
      },
    },
  ],
  /**
   * 首页频道卡：本模块自己往 `home-channel` 插槽登记，首页不需要知道八字存在。
   *
   * <p>文案、排序、落点全在这里 —— 八字被下架时，这条 widget 随模块一起消失，
   * 首页不会留下指向 /bazi 的死链。这也是「模块随时上下架」的具体落点：
   * 增删一门术数只动它自己的目录。</p>
   */
  widgets: [
    {
      id: 'home-channel:bazi',
      slot: 'home-channel',
      title: '八字排盘',
      order: 1,
      component: () => import('@/ui/components/channel-card/ChannelCard.vue'),
      props: {
        rn: 'Ⅰ · 八字',
        title: '八字排盘',
        desc: '四柱与五行分布已经能算，首页就能排；十神、藏干、大运仍在接入。',
        tags: ['四柱', '五行', '节气'],
        cta: '进入八字',
        art: 'bazi',
        to: '/bazi',
        ready: true,
      },
    },
  ],
  /**
   * 门类登记：档案页据此列出「八字」这一档，并能从一条八字档案跳回来回看。
   *
   * <p>回看只传 id，不传盘面 —— 盘面可能很大，塞进 URL 会撞浏览器长度上限；
   * 由八字页自己按 id 取档并还原表单，档案页不需要懂八字。</p>
   */
  divination: {
    type: 1,
    label: '八字',
    order: 1,
    review: (archive) => ({ path: '/bazi', query: { archive: archive.id } }),
  },
}

export default manifest
