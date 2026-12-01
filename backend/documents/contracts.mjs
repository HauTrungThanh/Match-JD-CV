import { createHash } from 'node:crypto'

export const documentSchemaVersion = 2
export const cvKey = (id) => 'cv:' + id
export const versionKey = (id) => 'cv-version:' + id
export const profileKey = (id) => 'candidate-profile:' + id
export const cvScope = (owner) => 'cvs:' + owner
export const versionScope = (cv) => 'cv-versions:' + cv
const digest = (value) => createHash('sha256').update(value).digest('hex')

// Deterministic, additive legacy projection; GET never changes records or private files.
export function legacyCv(owner, profile) {
  const resume = profile?.resume
  if (!resume?.fileKey || profile.defaultCvId || profile.schemaVersion >= documentSchemaVersion) return null
  const id = digest(owner + '/' + resume.fileKey)
  const versionId = digest('version/' + id)
  const cv = { schemaVersion: documentSchemaVersion, id, candidateId: owner, name: resume.fileName,
    currentVersionId: versionId, revision: 1, createdAt: resume.uploadedAt, updatedAt: resume.uploadedAt, deletedAt: null }
  const version = { schemaVersion: documentSchemaVersion, id: versionId, cvId: id, candidateId: owner,
    number: 1, fileKey: resume.fileKey, fileName: resume.fileName, uploadedAt: resume.uploadedAt,
    processingState: 'Unprocessed', parsedKey: null, parserVersion: null, legacy: true }
  return { cv, version }
}

export function planLegacyProfile(owner, profile) {
  if (profile?.accountId && profile.accountId !== owner) throw new TypeError('Profile owner mismatch')
  const legacy = legacyCv(owner, profile)
  if (!legacy) return { operations: [], rollback: [] }
  const { cv, version } = legacy
  const next = { ...profile, schemaVersion: documentSchemaVersion, defaultCvId: cv.id, cvCount: profile.cvCount ?? 1 }
  return {
    operations: [
      { type: 'create', key: cvKey(cv.id), value: cv, indexes: { scope: cvScope(owner) } },
      { type: 'create', key: versionKey(version.id), value: version, indexes: { scope: versionScope(cv.id) } },
      { type: 'update', key: profileKey(owner), expected: profile, value: next },
    ],
    rollback: [
      { type: 'remove', key: cvKey(cv.id), expected: cv },
      { type: 'remove', key: versionKey(version.id), expected: version },
      { type: 'update', key: profileKey(owner), expected: next, value: profile },
    ],
  }
}
