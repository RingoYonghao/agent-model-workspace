/**
 * 星曜释义库（点星查询用）。
 *
 * <p>只写中文：星名与释义都是紫微术语，翻成外文失去检索意义。覆盖十四主星 +
 * 六吉六煞 + 禄存/天马/红鸾/天喜/天刑/天姚；其余杂曜不写 —— 硬凑会变成没有依据的「解释」。</p>
 *
 * <p>定位是一句话本义 + 一句「用的时候注意什么」，<b>不做吉凶断语</b>（那属于论命，不是词条）。</p>
 */

export interface StarMeaning {
  name: string
  kind: 'major' | 'lucky' | 'evil' | 'other'
  text: string
}

const LIST: readonly StarMeaning[] = [
  { name: '紫微', kind: 'major', text: '帝座，主尊贵、统领、自尊心强。喜「百官朝拱」而成大局；独坐无辅则孤高，遇空劫易流于空想。' },
  { name: '天机', kind: 'major', text: '智星，主机谋、变通、思虑。善策划、反应快；思虑过多则易寡断，逢煞忌更显钻牛角尖。' },
  { name: '太阳', kind: 'major', text: '主贵、主名，博爱外向、肯付出。庙旺光大有名望，落陷则劳而少功。男命看父亲、女命看丈夫的重要参考。' },
  { name: '武曲', kind: 'major', text: '财星，主刚毅、果决、执行力。宜财经、武职、技术；性刚易孤，化忌时最忌冲财与冲婚。' },
  { name: '天同', kind: 'major', text: '福星，主温和、享受、随缘。喜安逸、人缘好；缺开创力，逢煞则「福不能享」，反成劳碌。' },
  { name: '廉贞', kind: 'major', text: '囚星，主才艺、交际、是非。能文能武、性烈有格；带桃花与官非色彩，化忌时须防法律与情绪问题。' },
  { name: '天府', kind: 'major', text: '库星，主稳重、保守、储蓄。善守成、有管理力；缺开创，喜见禄存则库实。' },
  { name: '太阴', kind: 'major', text: '主富、主内，温柔细腻、重感情。庙旺清秀有财气，落陷多愁善感。男命看母亲/妻子，女命看自身。' },
  { name: '贪狼', kind: 'major', text: '桃花星，主欲望、才艺、交际。多才多欲、善应酬；喜神仙之术，忌与昌曲同宫。' },
  { name: '巨门', kind: 'major', text: '暗星，主口舌、是非、研究。善辩、能钻深；易招口舌，庙旺者可凭言语为业（律师、教师、销售）。' },
  { name: '天相', kind: 'major', text: '印星，主辅佐、公正、服务。忠厚稳重、善协调；缺主见，最喜与紫微同宫（君臣相得）。' },
  { name: '天梁', kind: 'major', text: '荫星，主寿、主庇护、主老成。有长者风、能化解；喜摆架子，逢煞亦能逢凶化吉，唯过程辛苦。' },
  { name: '七杀', kind: 'major', text: '将星，主肃杀、开创、独断。宜武职与开拓性行业；性刚烈、一生多变动，落陷须防冲动致败。' },
  { name: '破军', kind: 'major', text: '耗星，主破旧立新、变动。宜开创新局、不宜守成；耗损大，忌与文昌同宫。' },

  { name: '左辅', kind: 'lucky', text: '辅佐之星，主平辈助力、贵人。与主星同宫能加分，单守则助力有限。' },
  { name: '右弼', kind: 'lucky', text: '辅佐之星，主晚辈/异性助力。与左辅合称「辅弼」，双星会照助力最显。' },
  { name: '文昌', kind: 'lucky', text: '文星，主文书、考试、条理。利科甲与正途功名；忌与贪狼同宫。' },
  { name: '文曲', kind: 'lucky', text: '文星，主口才、才艺、异路功名。偏艺术与应用型才华；忌与贪狼同宫。' },
  { name: '天魁', kind: 'lucky', text: '阳贵，主明助、提携（多来自长辈/上级）。与天钺合称「坐贵向贵」。' },
  { name: '天钺', kind: 'lucky', text: '阴贵，主暗助（多来自异性/平辈）。与天魁同会，贵人运最厚。' },

  { name: '擎羊', kind: 'evil', text: '刑星，主刑伤、刚烈、决断。入庙有魄力，落陷易伤；与陀罗夹主星称「羊陀夹忌」，最需留意。' },
  { name: '陀罗', kind: 'evil', text: '忌星，主拖延、纠缠、暗损。事情易拖长、反复；与擎羊同见主波折。' },
  { name: '火星', kind: 'evil', text: '煞星，主急躁、突发、火气。来得快去得快，宜防冲动与意外。' },
  { name: '铃星', kind: 'evil', text: '煞星，主阴狠、暗损、慢性压力。与火星合称「火铃」，主急变与急躁。' },
  { name: '地空', kind: 'evil', text: '空亡之星，主空想、落空、破财。与地劫合称「空劫」，最忌入财帛与命宫。' },
  { name: '地劫', kind: 'evil', text: '劫煞之星，主劫夺、波折。与地空同见主得而复失，宜稳守。' },

  { name: '禄存', kind: 'other', text: '财禄之星，主稳定收入与保守积累。必与擎羊、陀罗相邻（羊陀夹禄），故主有财但受制。' },
  { name: '天马', kind: 'other', text: '驿马之星，主奔波、迁移、外出。与禄存同宫称「禄马交驰」，主动中生财。' },
  { name: '红鸾', kind: 'other', text: '主婚喜、姻缘。逢流年引动常应婚嫁、添丁等喜事。' },
  { name: '天喜', kind: 'other', text: '主喜庆、人缘。与红鸾对宫，合称「鸾喜」。' },
  { name: '天刑', kind: 'other', text: '主刑法、纪律、孤克。亦主自律与专业技能（医、法、军警）。' },
  { name: '天姚', kind: 'other', text: '主风情、人缘、桃花。善交际、有魅力；须防因情生扰。' },
]

const MAP = new Map(LIST.map((item) => [item.name, item]))

export function starMeaningOf(name: string): StarMeaning | undefined {
  return MAP.get(name)
}

export function hasStarMeaning(name: string): boolean {
  return MAP.has(name)
}
