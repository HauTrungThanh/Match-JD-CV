export type EvidenceSpan = { start: number; end: number; quote: string; page: number | null; source: string }
export type ExtractedField = { value: string; evidence: EvidenceSpan; method: string }
export type SectionEntry = { text: string; evidence: EvidenceSpan }
export type NormalizedSkill = { id: string; label: string; category: string; taxonomyVersion: string; method: string; evidence: EvidenceSpan[] }
export type ParsedCv = {
  schemaVersion: number; kind: 'cv'; documentId: string | null; parserVersion: string; parsedAt: string;
  normalizedText: string; pageCount: number; warnings: string[]; sourceType?: 'docx'; extractionVersion?: string;
  taxonomyVersion?: string; normalizedSkills?: NormalizedSkill[];
  personal: { name: ExtractedField | null; email: ExtractedField | null; phone: ExtractedField | null; location: ExtractedField | null };
  skills: ExtractedField[] | null; tools: ExtractedField[] | null; languages: ExtractedField[] | null;
  experience: (SectionEntry & { period: { start: { year: number; month: number | null } | null; end: { year: number; month: number | null } | null; current: boolean } | null })[] | null;
  declaredExperienceYears: { value: number; evidence: EvidenceSpan; method: string } | null;
  education: SectionEntry[] | null; certifications: SectionEntry[] | null; projects: SectionEntry[] | null;
}
export type ParsedJd = {
  schemaVersion: number; kind: 'jd'; documentId: string | null; parserVersion: string; parsedAt: string; normalizedText: string; pageCount: number; sourceType?: 'docx'; extractionVersion?: string;
  fields: Record<'title' | 'company' | 'location' | 'salary' | 'experience' | 'employmentType' | 'workMode' | 'applicationDeadline' | 'department' | 'seniority' | 'education' | 'category', ExtractedField | null>;
  taxonomyVersion?: string; normalizedRequiredSkills?: NormalizedSkill[]; normalizedPreferredSkills?: NormalizedSkill[];
  responsibilities: SectionEntry[]; requirements: SectionEntry[]; preferred: SectionEntry[]; benefits: SectionEntry[];
  requiredSkills: ExtractedField[] | null; preferredSkills: ExtractedField[] | null; warnings: string[];
}
export const cvParserVersion: string
export const jdParserVersion: string
export function parseCvPages(pages: string[], options?: {documentId?: string; at?: string}): ParsedCv
export function parseJdPages(pages: string[], options?: {documentId?: string; at?: string}): ParsedJd
