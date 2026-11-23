import type { ModuleManifest } from '@hlw/contracts'

/**
 * 六爻频道。
 *
 * <p>三条路由：起卦与排盘同页（`/liuyao`）、AI 解卦（`/liuyao/chat`）、
 * 起卦历史（`/liuyao/history`）。后两条不进门户频道导航 —— 它们是从结果页进入的
 * 下游页面，出现在顶部导航里只会让人以为还有第二个入口。</p>
 *
 * <p>`divination.review` 是档案页「回看」的入口：模块自己声明「拿这条档案怎么回到
 * 本模块」，档案页因此不需要认识六爻。下架本模块时，档案页的回看按钮会随之消失，
 * 不会点进一个 404。</p>
 */
const manifest: ModuleManifest = {
  name: 'liuyao',
  routes: [
    {
      path: '/liuyao',
      name: 'Liuyao',
      component: () => import('./ui/pages/index.vue'),
      meta: {
        title: '六爻',
        accessCode: 'liuyao',
        portal: true,
        portalNav: true,
        art: 'liuyao',
        summary: '一卦六爻，以用神与动爻断当下之事的吉凶与应期。',
        order: 3,
        stage: 'ready',
      },
    },
    {
      path: '/liuyao/chat',
      name: 'LiuyaoChat',
      component: () => import('./ui/pages/chat.vue'),
      meta: {
        title: '六爻 · AI 解卦',
        accessCode: 'liuyao',
        portal: true,
        portalSide: true,
      },
    },
    {
      path: '/liuyao/history',
      name: 'LiuyaoHistory',
      component: () => import('./ui/pages/history.vue'),
      meta: {
        title: '六爻 · 起卦历史',
        accessCode: 'liuyao',
        portal: true,
        portalSide: true,
      },
    },
  ],
  /** 首页频道卡：本模块自己往 `home-channel` 登记，下架时卡片随之消失 */
  widgets: [
    {
      id: 'home-channel:liuyao',
      slot: 'home-channel',
      title: '六爻起卦',
      order: 3,
      component: () => import('@/ui/components/channel-card/ChannelCard.vue'),
      props: {
        rn: 'Ⅲ · 六爻',
        title: '六爻起卦',
        desc: '手工指定、铜钱摇卦、时间与数理四种起卦，纳甲装卦后可用 AI 解卦。',
        // 频道名已经是「六爻」，标签不再重复，换成用神这一层
        tags: ['本卦', '变卦', '用神'],
        cta: '进入六爻',
        art: 'liuyao',
        to: '/liuyao',
        ready: true,
      },
    },
  ],
  divination: {
    type: 5,
    label: '六爻',
    order: 3,
    review: (archive) => ({ path: '/liuyao', query: { archive: archive.id } }),
  },
}

export default manifest
