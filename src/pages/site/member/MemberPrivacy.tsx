// Privacidade (LGPD): o que a igreja guarda, baixar uma cópia e pedir correção ou exclusão.

import { useState } from 'react'
import { Download, Loader2, MessageCircle, ShieldCheck } from 'lucide-react'
import { getMemberMyData, memberError } from '@/services/member'
import { myDataText } from '@/lib/privacy'
import { whatsappUrl } from '@/lib/site'
import { useSite } from '../siteContext'
import { BackTitle, Label, Spinner, useMemberMe } from './memberParts'

const KEPT = [
  [
    'Identificação',
    'Nome, nascimento, CPF e RG. O CPF vai para o informe de contribuições e para as atas.',
  ],
  ['Contato', 'Celular, e-mail e endereço, para os avisos da igreja e o WhatsApp das escalas.'],
  ['Vida na igreja', 'Situação, batismo, data em que virou membro, grupos e família.'],
  ['Contribuições', 'Dízimos e ofertas que entraram no seu nome, para o informe anual.'],
]

export default function MemberPrivacy() {
  const { site, slug } = useSite()
  const { me, loading } = useMemberMe()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (loading || !me) return <Spinner />

  const download = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await getMemberMyData(slug)
      const blob = new Blob([myDataText(data)], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'meus-dados.txt'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (err) {
      setError(memberError(err).message || 'Não deu para baixar agora. Tente de novo.')
    } finally {
      setBusy(false)
    }
  }

  const ask = site.whatsapp
    ? whatsappUrl(
        site.whatsapp,
        `Olá! Sou ${me.profile.name} e quero pedir sobre os meus dados no cadastro da igreja: `,
      )
    : ''

  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 pb-32 pt-2 lg:pt-10">
      <BackTitle>Privacidade</BackTitle>

      <div className="c-card flex gap-3 p-4">
        <ShieldCheck className="h-6 w-6 shrink-0 text-[var(--c-blue)]" aria-hidden />
        <p className="text-[14px] font-medium leading-snug">
          A igreja usa os seus dados só para cuidar de você e organizar a vida da igreja. Ninguém de
          fora vê. Na equipe, cada pessoa só vê o que a sua função precisa, e o CPF aparece
          escondido nas telas.
        </p>
      </div>

      <Label>O que a igreja guarda</Label>
      <div className="c-card divide-y divide-[#eef1f5] px-4 py-1">
        {KEPT.map(([k, v]) => (
          <div key={k} className="py-3">
            <b className="block text-[14px] font-bold">{k}</b>
            <span className="block text-[12.5px] font-medium text-[var(--c-gray)]">{v}</span>
          </div>
        ))}
      </div>

      <Label>Seus direitos</Label>
      <div className="space-y-2">
        <button
          type="button"
          onClick={download}
          disabled={busy}
          className="c-card flex w-full items-center gap-3 p-4 text-left disabled:opacity-60"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--c-sky)] text-[var(--c-blue)]">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
          </span>
          <span className="flex-1">
            <b className="block text-[15px] font-extrabold">Baixar uma cópia dos meus dados</b>
            <span className="block text-[12.5px] font-medium text-[var(--c-gray)]">
              Um arquivo com a sua ficha, família, grupos e inscrições
            </span>
          </span>
        </button>
        {ask && (
          <a
            href={ask}
            target="_blank"
            rel="noreferrer"
            className="c-card flex w-full items-center gap-3 p-4"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--c-sky)] text-[var(--c-blue)]">
              <MessageCircle className="h-5 w-5" />
            </span>
            <span className="flex-1">
              <b className="block text-[15px] font-extrabold">Pedir correção ou exclusão</b>
              <span className="block text-[12.5px] font-medium text-[var(--c-gray)]">
                Fale com a secretaria pelo WhatsApp
              </span>
            </span>
          </a>
        )}
      </div>
      {error && (
        <p className="text-center text-[13.5px] font-bold text-[#c0392b]" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
