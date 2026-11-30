export const documentAccept = '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const isDocumentName = (name: string) => /\.(pdf|docx)$/i.test(name)
export const documentAction = (name: string) => name.toLowerCase().endsWith('.docx') ? 'Tải DOCX' : 'Xem PDF'
