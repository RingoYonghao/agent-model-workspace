/**
 * 国家别名（任何非标准叫法 → 表内简称），由 scripts/gen-country-alias.mjs 从
 * area.csv 的 alias 列生成，<b>不要手改本文件</b>。
 *
 * <p>alias 存「与 name 不同的任何叫法」：行政全称、简称别称、异译皆可；name 恒为简称。</p>
 *
 * <p>数据源：yudao-framework/.../resources/area.csv。后续 area.csv 迁移至数据表后，
 * 改 gen-country-alias.mjs 的读取方式（CSV → 接口）即可，本常量与消费方不变。</p>
 */
export const COUNTRY_ALIASES: Record<string, string> = {
  "大韩民国": "韩国",
  "印度共和国": "印度",
  "俄罗斯联邦": "俄罗斯",
  "德意志联邦共和国": "德国",
  "大不列颠及北爱尔兰联合王国": "英国",
  "荷兰王国": "荷兰",
  "法兰西共和国": "法国",
  "美利坚合众国": "美国"
}
