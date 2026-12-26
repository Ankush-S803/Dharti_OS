import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { pickLanguage } from '@/lib/i18n'
import { cn, Pills } from './kit'

/** One small button that names the other language, for places with little room. */
export function LangButton({ className }: { className?: string }) {
  const { i18n } = useTranslation(), hi = i18n.language === 'hi'
  return <button type="button" lang={hi ? 'en' : 'hi'} onClick={() => pickLanguage(hi ? 'en' : 'hi')} className={cn('inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold', className ?? 'bg-sunk text-ink hover:brightness-95')}><Languages className="size-4" aria-hidden="true" />{hi ? 'English' : 'हिंदी'}</button>
}

export function Lang() {
  const { i18n } = useTranslation()
  return <Pills label={i18n.language === 'hi' ? 'भाषा' : 'Language'} value={i18n.language === 'hi' ? 'hi' : 'en'} onChange={pickLanguage} options={[['hi', 'हिंदी'], ['en', 'English']]} />
}
