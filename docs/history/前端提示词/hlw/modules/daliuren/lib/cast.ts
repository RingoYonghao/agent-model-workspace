/**
 * 大六壬起课：表单 → 排盘信封。
 *
 * <p>只保留「正时课」：占时由引擎取时柱地支，不提供活时/自定义时（与小程序一致 ——
 * 那条路径已刻意移除，因为活时课的口径争议大且与档案回看对不上）。</p>
 */

import { castPan } from '@/pan/api'

import { toCastCfg } from './constants'
import type { DlrForm, DlrResult } from './context'
import type { DlrChart } from './types'

export async function castDaliuren(form: DlrForm): Promise<DlrResult> {
  const [date = '', time = '00:00'] = form.date.split(' ')

  const place =
    form.place !== undefined || form.longitude !== undefined
      ? {
          ...(form.place === undefined ? {} : { name: form.place }),
          ...(form.longitude === undefined ? {} : { longitude: form.longitude }),
          trueSolar: form.trueSolar,
        }
      : undefined

  const response = await castPan<DlrChart>({
    module: 'daliuren',
    subject: { name: form.name, gender: form.gender },
    matter: { kind: form.matterType, text: form.matter },
    time: { calendar: 'solar', date, time },
    ...(place === undefined ? {} : { place }),
    options: {
      // 空串 = 交给引擎按中气/时柱自动取，不能传 undefined 之外的假值
      ...(form.jiang === '' ? {} : { jiang: form.jiang }),
      ...(form.shi === '' ? {} : { shi: form.shi }),
      ...(form.birthYear > 0 ? { birthYear: form.birthYear } : {}),
      cfg: toCastCfg(form.settings),
    },
  })

  return {
    chart: response.chart,
    form,
    warnings: response.warnings.map((warning) => warning.message),
  }
}
