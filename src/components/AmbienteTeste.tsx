// Tarja fixa "AMBIENTE DE TESTE" no site publicado no teste (homologação). O workflow de
// publicação gera o site do teste com VITE_AMBIENTE=teste; na produção não aparece nada.
// Serve para ninguém confundir o teste com o sistema de verdade.
import { useEffect } from 'react'

export const AMBIENTE_TESTE = import.meta.env.VITE_AMBIENTE === 'teste'

export function AmbienteTeste({ ativo = AMBIENTE_TESTE }: { ativo?: boolean }) {
  useEffect(() => {
    if (!ativo) return
    const marcar = () => {
      if (!document.title.startsWith('[TESTE]')) document.title = `[TESTE] ${document.title}`
    }
    marcar()
    const titulo = document.querySelector('title')
    if (!titulo) return
    const obs = new MutationObserver(marcar)
    obs.observe(titulo, { childList: true })
    return () => obs.disconnect()
  }, [ativo])

  if (!ativo) return null
  // Moldura laranja em volta da tela inteira + etiqueta no topo: impossível confundir com a
  // produção, e sem cobrir botões (a moldura não recebe toques).
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[9998] border-[3px] border-orange-500"
      />
      <div
        role="status"
        aria-label="Ambiente de teste"
        className="pointer-events-none fixed top-[env(safe-area-inset-top)] left-1/2 z-[9999] -translate-x-1/2 rounded-b-lg bg-orange-600 px-4 py-1 text-xs font-bold uppercase tracking-wide text-white shadow-lg"
      >
        Ambiente de teste · dados de teste
      </div>
    </>
  )
}
