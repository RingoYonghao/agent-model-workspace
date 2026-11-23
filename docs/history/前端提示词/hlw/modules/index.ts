import type { ModuleManifest, ModuleRoute } from '@hlw/contracts'
import type { RouteRecordRaw } from 'vue-router'

/**
 * 域清单由文件系统自动聚合：新增业务域只需新建 modules/<domain>/manifest.ts，
 * 不需要修改本文件（01 文档 §7.1）。
 *
 * 这里只做「发现」与「类型转换」两件框架相关的事；某条路由此刻是否该启用，
 * 由 ui/registry/module-registry.ts 依据后端菜单决定 —— 发现与授权分离，
 * 模块才能在运行期被整体摘掉。
 */
const manifestModules = import.meta.glob<{ default: ModuleManifest }>('./*/manifest.ts', {
  eager: true,
})

export const manifestList: readonly ModuleManifest[] = Object.values(manifestModules).map(
  (mod) => mod.default,
)

/**
 * 契约层的框架无关描述符 → vue-router 记录。
 * 这是全工程唯一需要感知路由库类型的位置；替换路由库只需改本函数。
 * children 仅在非空时附带，因为 vue-router 的联合类型要求 children 与 redirect 互斥。
 */
export function toRouteRecord(route: ModuleRoute): RouteRecordRaw {
  const children = route.children?.map(toRouteRecord)
  return {
    path: route.path,
    name: route.name,
    component: route.component as unknown as RouteRecordRaw['component'],
    meta: route.meta,
    ...(children && children.length > 0 ? { children } : {}),
  } as RouteRecordRaw
}
