/**
 * 头像压缩：把用户选的图压到「够显示、够小」再上传。
 *
 * <p><b>为什么必须压</b>：手机相册原图动辄 3–8MB，直接上传会
 * ① 慢（弱网十几秒）；② 占存储；③ 列表页加载头像时流量浪费。
 * 头像显示尺寸只有 84rpx（约 42px），按 256×256 输出已经远超 2x 屏所需。</p>
 *
 * <p><b>两端实现不同</b>：</p>
 * <ul>
 *   <li>小程序：用 {@code uni.compressImage}（原生、快，支持 compressedWidth/Height），
 *       拿到的仍是临时文件路径，可直接 {@code uni.uploadFile}；</li>
 *   <li>H5：{@code uni.compressImage} 在小程序外的实现不可靠，改用 canvas 重绘 ——
 *       缩到 256、JPEG q0.8，再转 Blob 交给 {@code uploadBlob}（fetch + FormData）。</li>
 * </ul>
 *
 * <p>失败策略：压缩只是优化，任何一步失败都**回退原图**继续上传，
 * 不能因为"压不了"就让用户连头像都换不了。</p>
 */

/** 目标边长（px）：256 足够 84rpx 的头像在 3x 屏清晰，也远小于任何限额 */
const TARGET = 256

/** 小于这个体积就不压了（本身就是压缩过的图，再压只是掉质量） */
const SKIP_BELOW = 120 * 1024

/** JPEG 质量 */
const QUALITY = 0.8

export interface CompressedAvatar {
  /** 小程序端：临时文件路径（交给 uni.uploadFile） */
  path?: string
  /** H5 端：File 对象（交给 uploadBlob） */
  file?: File
  /** 压缩后体积（字节），用于日志与失败排查；取不到时为 0 */
  size: number
}

/**
 * 从 chooseImage 的结果里取一个可上传的对象。
 *
 * @param tempFilePath chooseImage 返回的 tempFilePaths[0]
 * @param file         H5 端 chooseImage 的 tempFiles[0].file（小程序端没有）
 */
export async function compressAvatar(tempFilePath: string, file?: File): Promise<CompressedAvatar> {
  /* #ifdef H5 */
  if (file) {
    if (file.size <= SKIP_BELOW) {
      return { file, size: file.size }
    }
    try {
      const compressed = await compressByCanvas(file)
      return { file: compressed, size: compressed.size }
    } catch (e) {
      console.warn('[avatar] canvas 压缩失败，回退原图:', e instanceof Error ? e.message : e)
      return { file, size: file.size }
    }
  }
  /* #endif */

  /* #ifdef MP-WEIXIN */
  try {
    // uni 的类型里没有导出 CompressImageSuccessData（只有 CompressVideo*），
    // 这里按官方文档的实际返回形状自己声明最小结构，避免为一个字段引整包类型。
    const res = await new Promise<{ tempFilePath: string }>((resolve, reject) => {
      uni.compressImage({
        src: tempFilePath,
        quality: 80,
        compressedWidth: TARGET,
        compressedHeight: TARGET,
        success: (r) => resolve({ tempFilePath: r.tempFilePath }),
        fail: reject
      } as UniApp.CompressImageOptions)
    })
    return { path: res.tempFilePath, size: 0 }
  } catch (e) {
    console.warn('[avatar] compressImage 失败，回退原图:', e instanceof Error ? e.message : e)
    return { path: tempFilePath, size: 0 }
  }
  /* #endif */

  /* #ifndef H5 || MP-WEIXIN */
  return { path: tempFilePath, size: 0 }
  /* #endif */
}

/* #ifdef H5 */
/**
 * canvas 缩放到 TARGET×TARGET（保持比例、居中裁剪成正方形），输出 JPEG。
 *
 * <p>为什么要裁成正方形：头像是圆形显示，非方图会被拉伸变形；
 * 先按"短边铺满"缩放再居中裁切，和主流 App 的头像行为一致。</p>
 */
async function compressByCanvas(file: File): Promise<File> {
  const bitmap = await loadImage(URL.createObjectURL(file))
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const sx = (bitmap.width - side) / 2
    const sy = (bitmap.height - side) / 2
    const canvas = document.createElement('canvas')
    canvas.width = TARGET
    canvas.height = TARGET
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas 2d 不可用')
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, TARGET, TARGET)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    if (!blob) throw new Error('toBlob 返回空')
    return new File([blob], 'avatar.jpg', { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(bitmap.src)
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = src
  })
}
/* #endif */
