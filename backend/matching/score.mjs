import { pdfPages } from '../documents/pdf.mjs'

function normalize(text) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replaceAll('đ', 'd')
}

export async function reviewPdf(bytes, criteria) {
  try {
    const pages = await pdfPages(bytes)
    if (pages.join(' ').trim().length < 30) return { manualReview: true, evidence: {} }

    const evidence = {}
    for (const criterion of criteria) {
      const label = normalize(criterion.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const phrase = new RegExp(`(?<![\\p{L}\\p{N}])${label}(?![\\p{L}\\p{N}])`, 'u')
      for (const [index, content] of pages.entries()) {
        const offset = normalize(content).search(phrase)
        if (offset < 0) continue
        const quote = content.slice(Math.max(0, offset - 85), offset + criterion.label.length + 110).replace(/\s+/g, ' ').trim()
        const hasContext = /\b(develop\w*|build|built|design\w*|implement\w*|maintain\w*|deploy\w*|phat trien|xay dung|thiet ke|trien khai|van hanh|bao tri)\b/.test(normalize(quote))
        evidence[criterion.id] = { status: hasContext ? 'matched' : 'review', quote, source: `Trang ${index + 1}` }
        if (hasContext) break
      }
    }
    return { manualReview: false, evidence }
  } catch {
    return { manualReview: true, evidence: {} }
  }
}
