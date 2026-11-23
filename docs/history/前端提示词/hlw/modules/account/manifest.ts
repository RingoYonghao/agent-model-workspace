import type { ModuleManifest } from '@hlw/contracts'

/**
 * 账户（个人中心）：账号资料 / 我的档案 / 排盘记录 / 我的收藏。
 *
 * <p><b>为什么 `alwaysAvailable: true`</b>：这是「看自己的东西」，不存在
 * 「哪个角色配不配看自己档案」的授权语义。若也依赖后端菜单，一旦菜单没配，
 * 左侧目录就会连人带页一起消失 —— 和设置页的处理一致。</p>
 *
 * <p><b>为什么不声明 `portalNav`</b>：`portalNav` 是「一门术数」的标记，
 * 会进顶部频道导航与页脚的法门列。账户是另一个维度（人的数据 vs 术数），
 * 混进去会让顶部多出「我的档案」这样一个不属于频道的东西。</p>
 *
 * <p><b>为什么 `order` 给 900 起</b>：order 决定了后端菜单缺失时的兜底落地页
 * （取最小 order 的模块）。账户页不该成为登录后的首页，给个足够大的值即可。</p>
 *
 * <h3>路由拆分的依据</h3>
 * <p>「我的档案」与「排盘记录」是同一份数据的两种口径（`draft` 为 false / true），
 * 因此共用一个组件、两个路由：侧栏各占一项，用户不必先进一个页面再找 tab；
 * 而组件只写一遍，口径差异收在 `meta.scope` 里。</p>
 *
 * <p>`/account/records` 保留原名而不是改成 `/account/archive`：它是已存在的
 * 外部书签与文档链接，为一个更贴切的词去换 URL 只会制造死链。</p>
 */
const manifest: ModuleManifest = {
  name: 'account',
  routes: [
    {
      path: '/account/profile',
      name: 'AccountProfile',
      component: () => import('./ui/pages/profile/index.vue'),
      meta: {
        // 这个页面是昵称 / 账号 ID / 身份，不是「档案」——
        // 旧标题「我的档案」会让用户在档案页和账号页之间反复确认自己点错没有
        title: '账号',
        portal: true,
        alwaysAvailable: true,
        order: 900,
      },
    },
    {
      path: '/account/records',
      name: 'AccountRecords',
      component: () => import('./ui/pages/records/index.vue'),
      meta: {
        title: '我的档案',
        scope: 'archive',
        portal: true,
        alwaysAvailable: true,
        order: 901,
      },
    },
    {
      path: '/account/history',
      name: 'AccountHistory',
      component: () => import('./ui/pages/records/index.vue'),
      meta: {
        title: '排盘记录',
        scope: 'record',
        portal: true,
        alwaysAvailable: true,
        order: 902,
      },
    },
    {
      path: '/account/favorites',
      name: 'AccountFavorites',
      component: () => import('./ui/pages/favorites/index.vue'),
      meta: {
        title: '我的收藏',
        portal: true,
        alwaysAvailable: true,
        order: 903,
      },
    },
  ],
}

export default manifest
