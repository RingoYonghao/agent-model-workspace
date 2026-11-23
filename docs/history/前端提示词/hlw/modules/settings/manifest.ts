import type { ModuleManifest } from '@hlw/contracts'

/**
 * 设置（主题 / 语言 / 本机数据）。
 *
 * <p><b>为什么 `alwaysAvailable: true`</b>：偏好设置是纯本机能力，
 * 没有"这个角色配不配改主题"的概念。若也依赖后端菜单，会出现
 * 「菜单没配 → 进不去设置 → 用户被锁死在深色主题上」。</p>
 *
 * <p><b>为什么 `order: 999`</b>：`buildManifestNav` 用模块最小 order 决定落地页权重，
 * 给个足够大的值可确保登录后不会落到设置页（历史上新增 almanac 时落地页被挤走过）。</p>
 *
 * <p><b>两条路由、一个页面</b>：同一个组件挂两个地址，因为两种语境的「壳」不同 ——
 * `/settings` 走后台布局（左侧是功能目录），`/account/settings` 声明 `portal: true`
 * 走站点外壳（顶部频道导航 + 页脚）。若只有前者，用户在门户侧栏点「设置」会当场
 * 跳出站点、丢掉侧栏与页脚，看起来像一个 bug。</p>
 *
 * <p><b>为什么不直接把 `/settings` 改成 portal</b>：那会让后台侧栏的设置入口
 * 跳到门户页，把问题推到另一边。地址分开、页面共用，两边都待在各自的壳里。</p>
 */
const manifest: ModuleManifest = {
  name: 'settings',
  routes: [
    {
      path: '/settings',
      name: 'Settings',
      component: () => import('./ui/pages/settings/index.vue'),
      meta: {
        title: '设置',
        alwaysAvailable: true,
        order: 999,
      },
    },
    {
      path: '/account/settings',
      name: 'AccountSettings',
      component: () => import('./ui/pages/settings/index.vue'),
      meta: {
        title: '设置',
        portal: true,
        alwaysAvailable: true,
        order: 998,
      },
    },
  ],
}

export default manifest
