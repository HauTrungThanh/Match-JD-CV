import { call, send } from '../../shared/api'
import type { ApplicationStatus } from '../../shared/model'

export type NotificationSettings = { revision: number; statusNotifications: boolean }
export type StatusNotification = { id: string; sequence: number; applicationId: string; jobId: string;
  title: string; status: ApplicationStatus; createdAt: string; readAt: string | null }
export type NotificationPage = { items: StatusNotification[]; nextCursor: string | null; unreadCount: number; retainedLimit: number }
export type Message = { id: string; sequence: number; authorId: string; authorName: string;
  authorRole: 'candidate' | 'recruiter'; body: string; createdAt: string }
export type MessagePage = { items: Message[]; messageCount: number; lastReadSequence: number; nextCursor: string | null }
export const communicationApi = {
  settings: (signal?: AbortSignal) => call<NotificationSettings>('/notification-settings', { signal }),
  saveSettings: (data: NotificationSettings) => send<NotificationSettings>('/notification-settings', data, 'PATCH'),
  notifications: (cursor = '', signal?: AbortSignal) => call<NotificationPage>('/notifications?cursor=' + encodeURIComponent(cursor), { signal }),
  readNotification: (id: string) => send<{ readAt: string }>('/notifications/' + encodeURIComponent(id) + '/read', {}),
  messages: (id: string, cursor = '', signal?: AbortSignal) => call<MessagePage>(`/applications/${id}/messages?cursor=${encodeURIComponent(cursor)}`, { signal }),
  sendMessage: (id: string, data: { body: string; requestId: string }) => send<Message>(`/applications/${id}/messages`, data),
  markRead: (id: string, throughSequence: number) => send<{ lastReadSequence: number }>(`/applications/${id}/read`, { throughSequence }),
}
export function communicationTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
  }).format(date) : 'Chưa rõ thời gian'
}
