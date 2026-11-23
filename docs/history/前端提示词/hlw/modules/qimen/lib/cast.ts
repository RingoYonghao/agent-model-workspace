/**
 * 奇门起局：把表单翻译成排盘信封，交给共用引擎。
 *
 * <p><b>为什么前端不算盘</b>：奇门有 5 种起局单位 × 3 种定局法 × 转/飞盘 × 阴阳遁，
 * 口径组合上百；两端各算一份必然出现「同一时刻两种盘」。引擎由 sidecar 统一提供，
 * 这里只做「表单 → 请求」的翻译。</p>
 *
 * <p>提交前必须过 {@link normalizeSettings}：非法组合（刻家配阳遁、飞盘配日家…）
 * 引擎会直接抛 PAN006，用户看到的是一句技术错误而不是可用的盘。</p>
 */

import { castPan } from '@/pan/api'

import { normalizeSettings, toCastOptions } from './constants'
import type { QimenForm, QimenResult } from './context'
import type { QimenChart } from './types'

/** `YYYY-MM-DD HH:mm` → `{ date, time }` */
function splitDateTime(text: string): { date: string; time: string } {
  const [date = '', time = '00:00'] = text.split(' ')
  return { date, time }
}

export async function castQimen(form: QimenForm): Promise<QimenResult> {
  const { settings, notes } = normalizeSettings(form.settings)
  const { date, time } = splitDateTime(form.date)

  const place =
    form.place !== undefined || form.longitude !== undefined
      ? {
          ...(form.place === undefined ? {} : { name: form.place }),
          ...(form.longitude === undefined ? {} : { longitude: form.longitude }),
          trueSolar: form.trueSolar,
        }
      : undefined

  const response = await castPan<QimenChart>({
    module: 'qimen',
    subject: { name: form.name, gender: form.gender },
    matter: { kind: form.matterType, text: form.matter },
    time: { calendar: 'solar', date, time },
    ...(place === undefined ? {} : { place }),
    options: toCastOptions(settings),
  })

  return { chart: response.chart, form: { ...form, settings }, notes }
}
