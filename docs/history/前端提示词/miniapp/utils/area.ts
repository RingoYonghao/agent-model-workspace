import levelData from 'province-city-china/dist/level.json'

/**
 * 全国省 / 市 / 区县三级区划（数据内置：province-city-china，来源国家统计局公开数据）。
 *
 * <p>为什么前端内置而不是调后端接口：① yudao 的 admin-api/system/area/tree 是
 * 管理端接口（admin token），小程序会员端不可调；② 本项目 agent-sys 库未启用
 * system_area 表；③ 区划数据极少变动，内置后离线可用、零请求。</p>
 *
 * <p><b>数据形态（踩过的坑）</b>：{@code level.json} 本身就是<b>三层嵌套</b>
 * （省 → 市 → 区县），省节点下的 children 是「市」而不是「区县」。
 * 之前用 {@code city.json} 的市去匹配省 children 的 {@code city} 字段，匹配到的其实是
 * <b>市节点自己</b>，导致第三列显示「湖州市」（与第二列重复）而不是吴兴区等区县。
 * 现在直接按嵌套结构展开，不再需要 city.json。</p>
 *
 * <p>两种例外（按"省节点下的 children 有没有下一级"判断，不靠硬编码省名）：</p>
 * <ul>
 *   <li>直辖市（京/津/沪/渝）：children 直接是区县 —— 市层退化为省名本身；</li>
 *   <li>港澳台等无下级数据：同样退化为「省 → 省」，只允许选到省级。</li>
 * </ul>
 */

export interface AreaNode {
  name: string
  children: AreaNode[]
}

/** level.json 的节点（省 / 市 / 区县共用，只有上层才带 children） */
interface RawLevelNode {
  name: string
  children?: RawLevelNode[]
}

/**
 * 虚拟市名：数据把省直辖的县级市归到「河南省-省直辖县级行政区划」这类节点下，
 * 名字既带省名前缀又毫无信息量，直接出现在第二列会让人以为选错了。
 */
const VIRTUAL_CITY = /直辖县级行政区划/

/**
 * 展平虚拟市：把「省直辖县级行政区划」的下级（济源市 / 仙桃市 / 石河子市…）提升为市级。
 *
 * <p>这些县级市本身没有下级，提升后表现为「河南省 → 济源市 → （空）」，选出来是
 * 「河南省 济源市」，符合直觉。</p>
 */
function flattenCities(cityNodes: RawLevelNode[]): RawLevelNode[] {
  const result: RawLevelNode[] = []
  for (const node of cityNodes) {
    if (VIRTUAL_CITY.test(node.name)) {
      for (const child of node.children ?? []) {
        result.push({ name: child.name, children: [] })
      }
      continue
    }
    result.push(node)
  }
  return result
}

function build(): AreaNode[] {
  return (levelData as unknown as RawLevelNode[]).map((prov) => {
    const cityNodes = flattenCities(prov.children ?? [])
    // 有任一下级还带 children → 说明这一层是「市」；否则说明它已经是区县（直辖市 / 港澳台）
    const hasCityLevel = cityNodes.some((node) => (node.children?.length ?? 0) > 0)

    if (!hasCityLevel) {
      return {
        name: prov.name,
        children: [
          {
            name: prov.name,
            children: cityNodes.map((district) => ({ name: district.name, children: [] as AreaNode[] }))
          }
        ]
      }
    }

    return {
      name: prov.name,
      children: cityNodes.map((city) => ({
        name: city.name,
        // 「省直辖县级行政区划」这类市节点的 children 可能为空，展开成空列即可
        children: (city.children ?? []).map((district) => ({ name: district.name, children: [] as AreaNode[] }))
      }))
    }
  })
}

/** 三级区划树（模块级构建一次，构建耗时毫秒级） */
export const AREA_TREE: AreaNode[] = build()
