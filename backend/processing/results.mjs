import { taskKey } from './tasks.mjs'

export async function versionWithProcessing(store, version) {
  if (!version.processingTaskId) return version
  const task = await store.get(taskKey(version.processingTaskId))
  if (!task || task.kind !== 'cv-parse' || task.documentId !== version.id || task.ownerId !== version.candidateId) {
    return { ...version, processingState: 'Failed', processingError: 'task-unavailable', parsedKey: null }
  }
  return { ...version, processingState: task.state, processingError: task.errorCode,
    parserVersion: task.parserVersion, parsedKey: task.state === 'Completed' ? task.result?.parsedKey ?? null : null }
}
