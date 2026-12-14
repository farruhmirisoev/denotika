import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CalendarLesson } from '@denotika/contracts'
import { haptic } from './telegram.ts'
import { lessonId } from './schedule.ts'

/** Opens a calendar lesson (creating its row first if needed). */
export function useOpenLesson() {
  const navigate = useNavigate()
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const open = async (lesson: CalendarLesson) => {
    const key = lesson.id ?? `${lesson.schedule_id}:${lesson.date}`
    setOpening(key); setError(null); haptic('light')
    try { navigate(`/app/lessons/${await lessonId(lesson)}`) } catch (e) { setError(e); haptic('error') } finally { setOpening(null) }
  }
  const busy = (lesson: CalendarLesson) => opening === (lesson.id ?? `${lesson.schedule_id}:${lesson.date}`)
  return { open, busy, error }
}

