export function resendPasswordReset({ apiKey, from }) {
  if (!apiKey || !from) return undefined

  return async ({ email, link }) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [email], subject: 'Đặt lại mật khẩu JD Match CV',
        text: `Mở liên kết sau trong vòng 30 phút để đặt lại mật khẩu JD Match CV.\n\n${link}\n\nBỏ qua email này nếu bạn không yêu cầu đặt lại mật khẩu.`,
      }),
      signal: AbortSignal.timeout(6000),
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error('Email provider rejected password reset')
  }
}
