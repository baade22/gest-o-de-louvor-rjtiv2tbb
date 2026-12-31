/* Botão "Desfazer" dentro do aviso (toast) depois de uma ação rápida que dá para voltar
   (revisão de design, etapa 4). Use: toast({ title, duration: UNDO_MS, action: undoAction(fn) }) */
import { Undo2 } from 'lucide-react'
import { ToastAction } from '@/components/ui/toast'

/** Tempo que o aviso com "Desfazer" fica na tela */
export const UNDO_MS = 8000

export function undoAction(onUndo: () => void | Promise<void>) {
  return (
    <ToastAction altText="Desfazer" onClick={() => void onUndo()} className="gap-1.5 font-semibold">
      <Undo2 className="h-4 w-4" aria-hidden />
      Desfazer
    </ToastAction>
  )
}
