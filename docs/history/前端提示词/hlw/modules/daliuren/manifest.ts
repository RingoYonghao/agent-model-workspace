import type { ModuleManifest } from '@hlw/contracts'

/**
 * 大六壬频道。
 *
 * <p>三条路由：起课与课盘同页（`/daliuren`）、AI 断课（`/daliuren/chat`）、起课历史（`/daliuren/history`）。
 * 后两条不进门户频道导航 —— 它们是从结果页进入的下游页面。</p>
 *
 * <p>`divination.review` 是档案页「回看」的入口：模块自己声明怎么回来，
 * 档案页不需要认识大六壬；本模块下架时回看按钮随之消失，不会点进 404。</p>
 */
const manifest: ModuleManifest = {
  name: 'daliuren',
  routes: [
    {
      path: '/daliuren',
      name: 'DaLiuRen',
      component: () => import('./ui/pages/index.vue'),
      meta: {
        title: '大六壬',
        accessCode: 'daliuren',
        portal: true,
        portalNav: true,
        art: 'daliuren',
        summary: '四课三传，以天地盘推演事态的起落与应期。',
        order: 5,
        stage: 'ready',
      },
    },
    {
      path: '/daliuren/chat',
      name: 'DaLiuRenChat',
      component: () => import('./ui/pages/chat.vue'),
      meta: {
        title: '大六壬 · AI 断课',
        accessCode: 'daliuren',
        portal: true,
        portalSide: true,
      },
    },
    {
      path: '/daliuren/history',
      name: 'DaLiuRenHistory',
      component: () => import('./ui/pages/history.vue'),
      meta: {
        title: '大六壬 · 起课历史',
        accessCode: 'daliuren',
        portal: true,
        portalSide: true,
      },
    },
  ],
  /** 首页频道卡：本模块自己往 `home-channel` 登记，下架时卡片随之消失 */
  widgets: [
    {
      id: 'home-channel:daliuren',
      slot: 'home-channel',
      title: '大六壬起课',
      order: 5,
      component: () => import('@/ui/components/channel-card/ChannelCard.vue'),
      props: {
        rn: 'Ⅴ · 大六壬',
        title: '大六壬起课',
        desc: '月将加占时起天地盘，四课三传定事之初、中、末；四种口径可切换对照。',
        tags: ['四课', '三传', '天将'],
        cta: '进入大六壬',
        art: 'daliuren',
        to: '/daliuren',
        ready: true,
      },
    },
  ],
  divination: {
    type: 3,
    label: '大六壬',
    order: 5,
    review: (archive) => ({ path: '/daliuren', query: { archive: archive.id } }),
  },
}

export default manifest
