import type { ModuleManifest } from '@hlw/contracts'

/**
 * 奇门频道。
 *
 * <p>三条路由：起局与排盘同页（`/qimen`）、AI 断局（`/qimen/chat`）、起局历史（`/qimen/history`）。
 * 后两条不进门户频道导航 —— 它们是从结果页进入的下游页面。</p>
 *
 * <p>`divination.review` 是档案页「回看」的入口：模块自己声明「拿这条档案怎么回到本模块」，
 * 档案页因此不需要认识奇门；本模块下架时回看按钮随之消失，不会点进 404。</p>
 */
const manifest: ModuleManifest = {
  name: 'qimen',
  routes: [
    {
      path: '/qimen',
      name: 'Qimen',
      component: () => import('./ui/pages/index.vue'),
      meta: {
        title: '奇门',
        accessCode: 'qimen',
        portal: true,
        portalNav: true,
        art: 'qimen',
        summary: '九宫排局，以八门与三奇六仪定时空之中的方位取舍。',
        order: 4,
        stage: 'ready',
      },
    },
    {
      path: '/qimen/chat',
      name: 'QimenChat',
      component: () => import('./ui/pages/chat.vue'),
      meta: {
        title: '奇门 · AI 断局',
        accessCode: 'qimen',
        portal: true,
        portalSide: true,
      },
    },
    {
      path: '/qimen/history',
      name: 'QimenHistory',
      component: () => import('./ui/pages/history.vue'),
      meta: {
        title: '奇门 · 起局历史',
        accessCode: 'qimen',
        portal: true,
        portalSide: true,
      },
    },
  ],
  /** 首页频道卡：本模块自己往 `home-channel` 登记，下架时卡片随之消失 */
  widgets: [
    {
      id: 'home-channel:qimen',
      slot: 'home-channel',
      title: '奇门遁甲',
      order: 4,
      component: () => import('@/ui/components/channel-card/ChannelCard.vue'),
      props: {
        rn: 'Ⅳ · 奇门',
        title: '奇门遁甲',
        desc: '时家 / 刻家 / 分家 / 年家 / 日家五种起局，转盘与飞盘两套布盘，九宫可点看克应。',
        tags: ['九宫', '八门', '用神'],
        cta: '进入奇门',
        art: 'qimen',
        to: '/qimen',
        ready: true,
      },
    },
  ],
  divination: {
    type: 2,
    label: '奇门',
    order: 4,
    review: (archive) => ({ path: '/qimen', query: { archive: archive.id } }),
  },
}

export default manifest
