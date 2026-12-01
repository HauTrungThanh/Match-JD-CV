// Shared by the explicitly gated cloud runner and an offline API contract rehearsal.
export function publicationPayload(runId, index) {
  return {
    confirmed: true,
    title: `${runId} Python developer ${index}`, company: 'Synthetic Company', department: 'Engineering', location: 'Synthetic city',
    summary: 'Controlled synthetic load for the JD Match CV experiment.', responsibilities: ['Build Python services.'],
    criteria: [{ label: 'Python', weight: 60, required: true }, { label: 'PostgreSQL', weight: 40, required: false }],
  }
}
