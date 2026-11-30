export const rubricAlgorithmVersion = 'rubric-evidence-v1'

const criteriaKey = (criteria) => JSON.stringify(criteria?.map(({ id, label, weight, required }) => ({ id, label, weight, required }))
  .sort((first, second) => first.id.localeCompare(second.id)))

function validCriteria(criteria) {
  return Array.isArray(criteria) && criteria.length > 0 && criteria.length <= 15 &&
    new Set(criteria.map((item) => item?.id)).size === criteria.length && criteria.every((item) =>
      typeof item?.id === 'string' && item.id.length > 0 && typeof item.label === 'string' &&
      typeof item.required === 'boolean' && Number.isInteger(item.weight) && item.weight > 0 && item.weight <= 100)
}

// Reproduces the existing UI weighted evidence policy for valid inputs. Not hybrid matching accuracy.
export function evaluateApplication(job, application) {
  const rawVersion = application.criteriaVersion ?? 1
  const criteriaVersion = Number.isInteger(rawVersion) && rawVersion > 0 ? rawVersion : null
  const jobVersion = job?.criteriaVersion ?? 1
  const criteria = application.criteriaSnapshot ?? job?.criteria
  const evidence = application.review?.evidence ?? {}
  let reason = 'evidence'
  if (!validCriteria(criteria)) reason = 'invalid-criteria'
  else if (criteriaVersion === null || criteriaVersion !== jobVersion) reason = 'criteria-version-mismatch'
  else if (application.criteriaSnapshot && (!validCriteria(job?.criteria) || criteriaKey(criteria) !== criteriaKey(job.criteria))) reason = 'criteria-version-mismatch'
  else if (!application.review || !evidence || typeof evidence !== 'object' || Array.isArray(evidence) ||
    (application.reviewState && !['pending', 'completed', 'manual'].includes(application.reviewState)) ||
    Object.values(evidence).some((entry) => !['matched', 'missing', 'review'].includes(entry?.status))) reason = 'invalid-evidence'

  const components = validCriteria(criteria) ? criteria.map((criterion) => {
    const state = evidence[criterion.id]?.status ?? 'missing'
    const status = ['matched', 'missing', 'review'].includes(state) ? state : 'review'
    return { id: criterion.id, status, points: status === 'matched' ? criterion.weight : 0,
      maxPoints: criterion.weight, required: criterion.required }
  }) : []
  const requiredCount = components.filter((item) => item.required).length
  const requiredMatched = components.filter((item) => item.required && item.status === 'matched').length
  const totalWeight = components.reduce((sum, item) => sum + item.maxPoints, 0)
  const matchedWeight = components.reduce((sum, item) => sum + item.points, 0)
  const pending = application.reviewState === 'pending'
  if (pending) reason = 'pending'
  else if (application.reviewState === 'manual' || application.review?.manualReview === true) reason = 'manual-review'
  const score = reason === 'evidence' ? Math.round(100 * matchedWeight / totalWeight) : null
  const status = pending ? 'pending' : score === null ? 'manual' : requiredMatched === requiredCount ? 'qualified' : 'missing'
  return { algorithmVersion: rubricAlgorithmVersion, criteriaVersion, score, status, reason,
    requiredMatched, requiredCount, matchedWeight, totalWeight, criteria: components }
}
