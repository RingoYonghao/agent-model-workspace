import type { ModuleManifest } from '@hlw/contracts'

/**
 * 紫微斗数频道。
 *
 * <p>三条路由：排盘与十二宫同页（`/ziwei`）、AI 断局（`/ziwei/chat`）、命例库（`/ziwei/history`）。
 * 后两条不进门户频道导航 —— 它们是从结果页进入的下游页面。</p>
 *
 * <p><b>本版能力边界</b>：本命盘（十二宫 + 三合/四化视图 + 大限条 + 宫位详情）已完成；
 * 运限（流年/流月/流日/流时）与飞星视图需要引擎的 horoscope 接口
 * （`capabilities.gaps` 写明「按需现算」），页面暂不渲染而非给一张口径不明的盘。</p>
 */
const manifest: ModuleManifest = {
  name: 'ziwei',
  routes: [
    {
      path: '/ziwei',
      name: 'Ziwei',
      component: () => import('./ui/pages/index.vue'),
      meta: {
        title: '紫微斗数',
        accessCode: 'ziwei',
        portal: true,
        portalNav: true,
        art: 'ziwei',
        summary: '以十二宫与十四主星安盘，看命局的层次、取用与四化流转。',
        order: 2,
        stage: 'ready',
      },
    },
    {
      path: '/ziwei/chat',
      name: 'ZiweiChat',
      component: () => import('./ui/pages/chat.vue'),
      meta: {
        title: '紫微 · AI 断局',
        accessCode: 'ziwei',
        portal: true,
        portalSide: true,
      },
    },
    {
      path: '/ziwei/history',
      name: 'ZiweiHistory',
      component: () => import('./ui/pages/history.vue'),
      meta: {
        title: '紫微 · 命例库',
        accessCode: 'ziwei',
        portal: true,
        portalSide: true,
      },
    },
  ],
  /** 首页频道卡：本模块自己往 `home-channel` 登记，下架时卡片随之消失 */
  widgets: [
    {
      id: 'home-channel:ziwei',
      slot: 'home-channel',
      title: '紫微十二宫',
      order: 2,
      component: () => import('@/ui/components/channel-card/ChannelCard.vue'),
      props: {
        rn: 'Ⅱ · 紫微斗数',
        title: '紫微十二宫',
        desc: '十四主星安十二宫，生年四化与庙旺一屏可见；三合、四化两种视图，点宫看星曜明细。',
        tags: ['命宫', '星曜', '四化'],
        cta: '进入紫微斗数',
        art: 'ziwei',
        to: '/ziwei',
        ready: true,
      },
    },
  ],
  divination: {
    type: 4,
    label: '紫微斗数',
    order: 2,
    review: (archive) => ({ path: '/ziwei', query: { archive: archive.id } }),
  },
}

export default manifest
