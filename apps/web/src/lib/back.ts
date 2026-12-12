import { useNavigate } from 'react-router-dom'
import { useBackButton } from './telegram.ts'

/** Telegram back button for a sub-screen: returns to where the coach came from
 * (e.g. a student opened from To‘lovlar goes back to To‘lovlar), or to
 * `fallback` when the screen was the first one opened. */
export function useBack(fallback: string): () => void {
  const navigate = useNavigate()
  const back = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) navigate(-1); else navigate(fallback)
  }
  useBackButton(back)
  return back
}
