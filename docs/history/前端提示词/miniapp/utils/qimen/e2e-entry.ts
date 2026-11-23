/**
 * E2E 打包入口：只暴露对接测试需要的两个函数。
 * 独立入口而不是直接 bundle index.ts，避免把无关导出一起拖进产物。
 */
export { paiPan } from '@/utils/qimen/engine'
export { buildQimenPrompt } from '@/utils/qimen/prompt'
