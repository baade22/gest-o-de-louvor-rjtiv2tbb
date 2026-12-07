// Página de impressão dos envios automáticos do Financeiro (/imprimir/relatorio#código).
//
// Quem abre é o serviço de PDF da VPS (deploy/whatsapp/relatorios), num Chromium sem tela.
// O código (de uso único, vale 5 minutos) vem depois do # (não passa pelo servidor nos
// logs) e é trocado por uma sessão curta e pelo relatório a imprimir. A folha é a mesma da
// tela Relatórios; quando fica pronta, window.__LF_REPORT.ready avisa o serviço.
import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { errorMessage } from './shared'
import FinanceReports, { REPORTS, type ReportKey, type ReportPrintPreset } from './FinanceReports'

interface Claim {
  token: string
  record: Record<string, unknown> & { id: string }
  church_id: string
  report: string
  from: string
  to: string
  congregation: string
  levels: string
  detail: string
}

export default function ReportPrint() {
  const { currentChurch, isLoading, role } = useAuth()
  const [preset, setPreset] = useState<(ReportPrintPreset & { churchId: string }) | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const code = window.location.hash.replace(/^#/, '')
    window.history.replaceState(null, '', window.location.pathname)
    if (!code) {
      setError('Falta o código do relatório.')
      return
    }
    pb.send<Claim>('/backend/v1/public/report-render/claim', {
      method: 'POST',
      body: { code },
    })
      .then((c) => {
        if (!REPORTS.some((r) => r.key === c.report)) throw new Error('Relatório desconhecido.')
        localStorage.setItem('louvorflow_church_id', c.church_id)
        pb.authStore.save(c.token, c.record as never)
        setPreset({
          churchId: c.church_id,
          report: c.report as ReportKey,
          from: c.from,
          to: c.to,
          congregation: c.congregation,
          levels: c.levels,
          detail: c.detail,
        })
      })
      .catch((err) => setError(errorMessage(err, 'Código inválido.')))
  }, [])

  useEffect(() => {
    if (error) window.__LF_REPORT = { error }
  }, [error])

  if (error) return <p className="p-8 text-center text-slate-500">{error}</p>
  if (!preset || isLoading || !role || currentChurch?.id !== preset.churchId) return null
  return (
    <div className="bg-white">
      <FinanceReports print={preset} />
    </div>
  )
}
