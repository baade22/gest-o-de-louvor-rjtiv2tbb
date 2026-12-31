/* Erro do campo, logo abaixo dele (revisão de design, etapa 4): a pessoa vê o que corrigir sem
   procurar numa mensagem solta. Ligue ao campo com aria-describedby={fieldErrorId(id)}. */
import { AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

export const fieldErrorId = (id: string) => `${id}-erro`

export function FieldError({
  id,
  message,
  className,
}: {
  id: string
  message?: string
  className?: string
}) {
  if (!message) return null
  return (
    <p
      id={fieldErrorId(id)}
      role="alert"
      className={cn('flex items-start gap-1 text-xs font-medium text-danger', className)}
    >
      <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  )
}

/** Classe para pintar a borda do campo com erro */
export const fieldErrorRing = (message?: string) =>
  message ? 'border-danger ring-1 ring-danger/30 focus-visible:ring-danger' : ''
