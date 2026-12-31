// Desafio anti-robô da Cloudflare (Turnstile) no "Receber código" da área do membro.
// O servidor diz a chave pública; sem chave, nada é carregado e o pedido segue sem token.
import { useCallback, useEffect, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let loading: Promise<void> | null = null
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (loading) return loading
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      loading = null
      reject(new Error('turnstile'))
    }
    document.head.appendChild(s)
  })
  return loading
}

export function useTurnstile() {
  const ref = useRef<HTMLDivElement>(null)
  const [siteKey, setSiteKey] = useState('')
  const widget = useRef('')
  const token = useRef('')

  useEffect(() => {
    let alive = true
    pb.send<{ site_key?: string }>('/backend/v1/public/member/challenge', { method: 'GET' })
      .then((r) => alive && setSiteKey(String(r.site_key || '')))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!siteKey || !ref.current) return
    let gone = false
    loadScript()
      .then(() => {
        if (gone || !ref.current || !window.turnstile) return
        widget.current = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          appearance: 'interaction-only',
          language: 'pt-br',
          callback: (t: string) => {
            token.current = t
          },
          'expired-callback': () => {
            token.current = ''
          },
          'error-callback': () => {
            token.current = ''
          },
        })
      })
      .catch(() => {})
    return () => {
      gone = true
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current)
      widget.current = ''
    }
  }, [siteKey])

  // Espera o token (até 15 s); depois de usado, o desafio recomeça para o próximo pedido
  const take = useCallback(async (): Promise<string | undefined> => {
    if (!siteKey) return undefined
    for (let i = 0; i < 50 && !token.current; i++) await new Promise((r) => setTimeout(r, 300))
    const t = token.current
    token.current = ''
    if (widget.current && window.turnstile) window.turnstile.reset(widget.current)
    return t || undefined
  }, [siteKey])

  return { ref, take }
}
