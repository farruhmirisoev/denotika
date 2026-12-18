import { ChevronRight } from 'lucide-react'
import type { CalendarLesson } from '@denotika/contracts'
import { Card, RunLoader } from '../ui.tsx'
import { lessonState } from '../lib/schedule.ts'
import { t } from '../lib/i18n.ts'

/** One lesson row: time column, group, state. Shared with the Bosh "Bugun" card. */
export function LessonRow({ lesson, onOpen, busy }: { lesson: CalendarLesson; onOpen: () => void; busy?: boolean }) {
  const state = lessonState(lesson)
  return (
    <button type="button" onClick={onOpen} className="press block w-full text-left" aria-label={`${lesson.group_name}, ${lesson.starts_at}`}>
      <Card className={`flex items-center gap-3 px-3 py-3 ${lesson.cancelled ? 'opacity-60' : ''}`}>
        <div className="w-14 shrink-0 text-center">
          <p className={`num text-[1.05rem] leading-none ${lesson.cancelled ? 'line-through' : ''}`}>{lesson.starts_at}</p>
          <p className="mt-1 text-xs tabular-nums text-hint">{lesson.ends_at}</p>
        </div>
        <div className="h-9 w-px shrink-0 bg-border-strong" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{lesson.group_name}</p>
          <p className={`truncate text-xs ${state.tone === 'danger' ? 'text-danger' : state.tone === 'warning' ? 'text-warning' : state.tone === 'success' ? 'text-success' : 'text-hint'}`}>
            {state.text}{lesson.extra ? ` · ${t('qo‘shimcha')}` : lesson.moved ? ` · ${t('ko‘chirilgan')}` : ''}
          </p>
        </div>
        {busy ? <RunLoader size={16} /> : <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />}
      </Card>
    </button>
  )
}

