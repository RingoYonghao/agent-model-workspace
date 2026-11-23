import type { ModuleManifest } from '@hlw/contracts'

/**
 * 站点首页（C 端门户）。
 *
 * 与后台业务模块的区别在于 `meta.portal`：布局见到它会跳过侧边栏与后台顶栏，
 * 由页面自带站点导航（干支条 + 频道导航）全宽渲染。
 *
 * <p><b>首页不持有任何频道数据</b>。五张频道卡由八字、紫微、六爻、奇门、大六壬
 * 各自的 manifest.widgets 往 `home-channel` 插槽登记，首页只负责渲染这个位置
 * （见 `ui/components/sections/channel-grid.vue`）。</p>
 *
 * <p>这条边界是「模块随时上下架」的硬要求：如果卡片写在这里，新增一门术数要改首页，
 * 下架一门术数则会留下指向已删路由的死链 —— 而首页是登录后的兜底落地页，
 * 它不能因为某个业务模块被摘掉而变得不可用。</p>
 */
const manifest: ModuleManifest = {
  name: 'home',
  routes: [
    {
      path: '/home',
      name: 'Home',
      component: () => import('./ui/pages/home/index.vue'),
      /**
       * alwaysAvailable：首页是登录后的兜底落地页，不参与菜单授权。
       * 若也要求授权，账号一旦没被分配任何菜单，登录后就无页可落。
       */
      meta: {
        title: '首页',
        alwaysAvailable: true,
        portal: true,
        // 频道导航由清单驱动：本模块声明自己是频道 0，其余频道各自声明，无需互知
        portalNav: true,
        /**
         * 首页是纯营销页，全宽无侧栏。
         * 其余频道页（八字/紫微斗数/六爻/奇门/大六壬）不声明此项，
         * 按默认值走「门户 + 侧栏」：用户从侧边菜单点进具体模块后，
         * 菜单要留在原地，否则等于把导航弄丢了。
         */
        portalSide: false,
        order: 0,
      },
    },
  ],
}

export default manifest
