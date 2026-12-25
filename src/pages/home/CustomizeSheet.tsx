import React from 'react'
import { ArrowDown, ArrowUp, Lock } from 'lucide-react'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import {
  AREA_LABELS,
  DEFAULT_PREFS,
  moveBlock,
  orderedBlocks,
  toggleBlock,
  type HomeArea,
  type HomePrefs,
} from '@/lib/home'

/** Personalizar o Início: liga e desliga blocos, muda a ordem e escolhe a aba inicial. */
export default function CustomizeSheet({
  open,
  onOpenChange,
  areas,
  prefs,
  onChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  areas: HomeArea[]
  prefs: HomePrefs
  onChange: (prefs: HomePrefs) => void
}) {
  const hidden = new Set(prefs.hidden)
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-slate-200 p-5 text-left">
          <SheetTitle>Personalizar o Início</SheetTitle>
          <SheetDescription>
            Só aparecem blocos das áreas que o seu perfil libera. Fica guardado neste aparelho.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {areas.length > 1 && (
            <div>
              <div className="mb-2 text-sm font-semibold text-slate-900">Abrir o Início em</div>
              <div className="flex flex-wrap gap-2">
                {(['tudo', ...areas] as const).map((tab) => {
                  const on = (prefs.startTab || 'tudo') === tab
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => onChange({ ...prefs, startTab: tab })}
                      className={
                        on
                          ? 'rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white'
                          : 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600'
                      }
                    >
                      {tab === 'tudo' ? 'Tudo' : AREA_LABELS[tab]}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
            <Lock className="h-4 w-4 text-slate-400" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">Para resolver</div>
              <div className="text-xs text-slate-500">
                Sempre no topo, com as pendências das suas áreas
              </div>
            </div>
          </div>
          {areas.map((area) => {
            const blocks = orderedBlocks(area, prefs)
            return (
              <div key={area}>
                <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {AREA_LABELS[area]}
                </div>
                <div className="space-y-1.5">
                  {blocks.map((b, i) => (
                    <div
                      key={b.id}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5"
                    >
                      <div className="flex flex-col">
                        <button
                          type="button"
                          aria-label={`Subir ${b.label}`}
                          disabled={i === 0}
                          onClick={() => onChange(moveBlock(prefs, area, b.id, -1))}
                          className="rounded p-0.5 text-slate-400 hover:text-slate-800 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Descer ${b.label}`}
                          disabled={i === blocks.length - 1}
                          onClick={() => onChange(moveBlock(prefs, area, b.id, 1))}
                          className="rounded p-0.5 text-slate-400 hover:text-slate-800 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <span className="min-w-0 flex-1 text-sm text-slate-800">{b.label}</span>
                      <Switch
                        checked={!hidden.has(b.id)}
                        onCheckedChange={() => onChange(toggleBlock(prefs, b.id))}
                        aria-label={`Mostrar ${b.label}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="ghost" onClick={() => onChange(DEFAULT_PREFS)}>
            Voltar ao padrão
          </Button>
          <Button
            className="bg-teal-700 text-white hover:bg-teal-800"
            onClick={() => onOpenChange(false)}
          >
            Pronto
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
