/**
 * 紫微起盘：表单 → 排盘信封。
 *
 * <p><b>日期格式必须是 `YYYY-M-D`（不补零）</b>：引擎按这个格式解析，补零会被当成非法日期
 * 并返回 `{ error }`，而 sidecar 会把 `{ error }` 转成 PAN002 —— 用户看到的是一句
 * 「紫微排盘失败：非法日期」，很难联想到「看起来更规范」的补零写法才是元凶。</p>
 *
 * <p>性别用 `男/女` 而不是 `male/female`：引擎的 ZiweiGender 是前者，传错不报错，
 * 但大限顺逆会整个反过来。</p>
 */

import { castPan } from '@/pan/api'

import { toCastOptions, unpadDate } from './constants'
import type { ZiweiForm, ZiweiResult } from './context'
import type { ZiweiChart } from './types'

export async function castZiwei(form: ZiweiForm): Promise<ZiweiResult> {
  const date = unpadDate(form.date)

  const place =
    form.birthPlace !== undefined || form.longitude !== undefined
      ? {
          ...(form.birthPlace === undefined ? {} : { name: form.birthPlace }),
          ...(form.longitude === undefined ? {} : { longitude: form.longitude }),
          trueSolar: form.trueSolar,
        }
      : undefined

  const response = await castPan<ZiweiChart>({
    module: 'ziwei',
    subject: { name: form.name, gender: form.gender === '女' ? 'female' : 'male' },
    matter: { text: form.matter },
    time: {
      calendar: form.calendar,
      date,
      time: form.time,
      leapMonth: form.leapMonth,
    },
    ...(place === undefined ? {} : { place }),
    options: toCastOptions(form.settings),
  })

  return {
    chart: response.chart,
    form,
    warnings: response.warnings.map((warning) => warning.message),
    eventTime: new Date(`${form.date.replace(/-/g, '/')} ${form.time}`).getTime(),
  }
}
