import React from 'react';
import { MessageSquare, Sparkles, History, X } from 'lucide-react';

export type RightTab = 'comments' | 'ai' | 'history';

interface RightSidebarProps {
  activeTab: RightTab;
  onChangeTab: (tab: RightTab) => void;
  openCommentCount: number;
  onCloseMobile?: () => void;
  children: React.ReactNode;
}

export const RightSidebar: React.FC<RightSidebarProps> = ({
  activeTab,
  onChangeTab,
  openCommentCount,
  onCloseMobile,
  children,
}) => {
  return (
    <aside className="w-[90vw] max-w-80 lg:w-80 bg-white border-l border-slate-200/80 flex flex-col shrink-0 h-full overflow-hidden">
      <div className="px-2 pt-2 border-b border-slate-200/80 flex items-center gap-1 shrink-0">
        {(
          [
            { id: 'ai', label: 'AI', fullLabel: 'AI Tools', icon: Sparkles },
            { id: 'comments', label: 'Comments', fullLabel: 'Comments', icon: MessageSquare, badge: openCommentCount },
            { id: 'history', label: 'History', fullLabel: 'History', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex-1 flex items-center justify-center gap-1 py-2 px-1.5 sm:px-2 text-[11px] sm:text-xs font-semibold rounded-t-xl border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-indigo-600 text-indigo-700 bg-indigo-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">{tab.label}</span>
              <span className="hidden sm:inline">{tab.fullLabel}</span>
              {'badge' in tab && tab.badge > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close panel"
            className="lg:hidden p-1.5 mb-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-hidden">{children}</div>
    </aside>
  );
};
