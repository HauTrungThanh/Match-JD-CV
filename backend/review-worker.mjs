import { reviewPdf } from './matching/score.mjs'
import { openAwsStore } from './storage/aws-store.mjs'

const store = openAwsStore(process.env.JD_TABLE, process.env.JD_CV_BUCKET)

async function processApplication(key) {
  const original = await store.get(key)
  if (!original || original.reviewState !== 'pending') return
  if (!Array.isArray(original.criteriaSnapshot) || original.criteriaSnapshot.length === 0) {
    throw new Error('Pending application has no rubric snapshot')
  }
  const { bytes } = await store.getFile(original.fileKey)
  const review = await reviewPdf(bytes, original.criteriaSnapshot)
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = attempt === 0 ? original : await store.get(key)
    if (!current || current.reviewState !== 'pending') return
    if (current.fileKey !== original.fileKey || current.criteriaVersion !== original.criteriaVersion) {
      throw new Error('Application identity changed during review')
    }
    const saved = await store.update(key, {
      ...current, review, reviewState: review.manualReview ? 'manual' : 'completed',
      reviewedAt: new Date().toISOString(),
    }, current)
    if (saved) return
  }
  throw new Error('Application changed concurrently; retry review')
}

export async function handler(event) {
  const batchItemFailures = []
  for (const record of event.Records ?? []) {
    const key = record.dynamodb?.Keys?.key?.S
    if (record.eventName !== 'INSERT' || !/^application:[a-f0-9]{64}$/.test(key ?? '')) continue
    try {
      await processApplication(key)
    } catch {
      const itemIdentifier = record.dynamodb?.SequenceNumber ?? record.eventID
      if (!itemIdentifier) throw new Error('Failed review has no retry identifier')
      batchItemFailures.push({ itemIdentifier })
      // Exclude CV text, names, filenames, cookies and raw AWS error payloads.
      console.error(JSON.stringify({ event: 'cv_review_failed', recordId: itemIdentifier }))
    }
  }
  return { batchItemFailures }
}
