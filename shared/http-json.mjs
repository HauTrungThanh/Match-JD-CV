// Bound the full fetch + JSON body read. Never retry a write after an uncertain response.
export class RequestTimeoutError extends Error {
  constructor() {
    super('Yêu cầu phản hồi quá lâu. Kiểm tra dữ liệu đã lưu trước khi thử lại.')
    this.name = 'RequestTimeoutError'
  }
}

export async function fetchJson(input, init = {}, { timeoutMs = 35_000, fetcher = globalThis.fetch } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('Invalid request timeout')
  const controller = new AbortController()
  const abort = () => controller.abort(init.signal.reason)
  if (init.signal?.aborted) throw init.signal.reason
  init.signal?.addEventListener('abort', abort, { once: true })
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort(new RequestTimeoutError()) }, timeoutMs)
  try {
    const response = await fetcher(input, { ...init, signal: controller.signal })
    let result
    try { result = await response.json() }
    catch (error) {
      if (controller.signal.aborted) throw error
      if (response.ok) throw new Error('Máy chủ trả về dữ liệu không hợp lệ.')
      result = null
    }
    return { ok: response.ok, status: response.status, result }
  } catch (error) {
    if (init.signal?.aborted) throw init.signal.reason
    if (timedOut) throw new RequestTimeoutError()
    if (error instanceof TypeError) throw new Error('Không thể kết nối máy chủ. Kiểm tra kết nối mạng rồi thử lại.', { cause: error })
    throw error
  } finally {
    clearTimeout(timer)
    init.signal?.removeEventListener('abort', abort)
  }
}
