import { Link } from '@tanstack/react-router'
import { Button } from '@/ui/kit'
import { Mascot } from '@/ui/Mascot'
import { tr } from '@/lib/tr'

const Middle = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <main className="grid min-h-dvh place-items-center p-6 text-center"><div><Mascot size={130} className="mx-auto" /><h1 className="mt-4 text-3xl">{title}</h1><p className="mx-auto mt-1 max-w-sm text-mute">{text}</p><div className="mt-5">{children}</div></div></main>
)
export const Lost = () => <Middle title={tr('This road ends here')} text={tr('There is no page at this address. The link may be old.')}><Link to="/"><Button>{tr('Go to the home page')}</Button></Link></Middle>
export const Oops = ({ error }: { error: unknown }) => <Middle title={tr('This page could not open')} text={(error as Error)?.message || tr('Check your connection and try again.')}><Button onClick={() => location.reload()}>{tr('Try again')}</Button></Middle>
export const Wait = () => <div className="grid min-h-[50dvh] place-items-center" role="status" aria-label={tr('Loading')}><Mascot size={84} /></div>
