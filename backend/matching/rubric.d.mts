export const rubricAlgorithmVersion: 'rubric-evidence-v1'
export type RubricAssessment = {
  algorithmVersion: typeof rubricAlgorithmVersion
  criteriaVersion: number | null
  score: number | null
  status: 'qualified' | 'missing' | 'manual' | 'pending'
  reason: 'evidence' | 'pending' | 'manual-review' | 'invalid-criteria' | 'criteria-version-mismatch' | 'invalid-evidence'
  requiredMatched: number
  requiredCount: number
  matchedWeight: number
  totalWeight: number
  criteria: { id: string; status: 'matched' | 'missing' | 'review'; points: number; maxPoints: number; required: boolean }[]
}
export function evaluateApplication(job: unknown, application: unknown): RubricAssessment
