import { useQuery } from '@tanstack/react-query'
import { useParams } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Printer } from 'lucide-react'
import { api } from '@/lib/api'
import { native } from '@/lib/native'
import { BillPaper, JobProof, Payments, type Bill } from '@/office/Bills'
import { PayCard, type Payable } from './Pay'
import { Button, Load, ThemeSwitch } from '@/ui/kit'
import { LangButton } from '@/ui/Lang'
import { learn, tr } from '@/lib/tr'

export default function PublicBill() {
  const { t } = useTranslation(), { token } = useParams({ strict: false }) as { token: string }, q = useQuery({ queryKey: ['bills', 'public', token], queryFn: async () => { const b = await api<Bill & Payable>(`/public/bill/${token}`); if (b.job) learn([{ name: b.job.service, name_hi: b.job.service_hi }]); return b } })
  return <main className="mx-auto max-w-2xl px-4 py-8"><div className="no-print mb-4 flex justify-between">{native ? <Button look="soft" icon={ArrowLeft} onClick={() => history.back()}>{t('app.back')}</Button> : <div className="flex items-center gap-2"><ThemeSwitch /><LangButton /></div>}{!native && <Button look="soft" icon={Printer} onClick={() => print()}>{tr('Print')}</Button>}</div><Load q={q}>{(b) => <div className="grid gap-5"><PayCard b={b} /><BillPaper b={b} />{b.payments.length > 0 && <Payments b={b} />}<JobProof b={b} /></div>}</Load></main>
}
