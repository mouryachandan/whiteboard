import React from 'react';
import { Bell, CheckCheck, Sparkles, AtSign, Share2, Shield } from 'lucide-react';
import type { NotificationDTO } from '@mirro/shared';

interface NotificationsPopoverProps {
  notifications: NotificationDTO[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelect: (n: NotificationDTO) => void;
  onClose: () => void;
}

export const NotificationsPopover: React.FC<NotificationsPopoverProps> = ({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onSelect,
}) => {
  const iconFor = (type: NotificationDTO['type']) => {
    switch (type) {
      case 'mention': return <AtSign className="w-3.5 h-3.5 text-indigo-600" />;
      case 'ai_complete': return <Sparkles className="w-3.5 h-3.5 text-violet-600" />;
      case 'share': return <Share2 className="w-3.5 h-3.5 text-emerald-600" />;
      case 'role_change': return <Shield className="w-3.5 h-3.5 text-amber-600" />;
      default: return <Bell className="w-3.5 h-3.5 text-slate-500" />;
    }
  };

  return (
    <div className="fixed right-2 left-2 top-16 sm:left-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-80 bg-white border border-slate-200 rounded-2xl shadow-float overflow-hidden z-50 animate-fade-in">
      <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-900">Notifications</span>
        {notifications.some((n) => !n.readAt) && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark all read
          </button>
        )}
      </div>

      <div className="max-h-80 overflow-y-auto mirro-scroll divide-y divide-slate-100">
        {notifications.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            You're all caught up!
          </div>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.readAt) onMarkRead(n.id);
                onSelect(n);
              }}
              className={`w-full px-4 py-3 text-left flex items-start gap-2.5 hover:bg-slate-50 transition-colors ${
                !n.readAt ? 'bg-indigo-50/40' : ''
              }`}
            >
              <div className="mt-0.5 p-1.5 rounded-lg bg-slate-100 shrink-0">
                {iconFor(n.type)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 truncate">{n.title}</span>
                  {!n.readAt && <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />}
                </div>
                <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{n.body}</p>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
