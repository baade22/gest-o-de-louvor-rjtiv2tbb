/* Busca rápida de telas (Ctrl K / ⌘K no computador, lupa no celular). Mostra só as telas
   que a pessoa pode abrir, agrupadas como no menu. */
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'

export interface SearchSection {
  label?: string
  items: { to: string; label: string; icon: LucideIcon }[]
}

export function QuickSearch({
  open,
  onOpenChange,
  sections,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sections: SearchSection[]
}) {
  const navigate = useNavigate()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Buscar tela: membros, conciliação, escalas…" className="text-base" />
      <CommandList className="max-h-[60dvh]">
        <CommandEmpty>Nenhuma tela com esse nome.</CommandEmpty>
        {sections.map((section, i) => (
          <CommandGroup key={section.label || i} heading={section.label || 'Principal'}>
            {section.items.map((item) => (
              <CommandItem
                key={item.to}
                value={`${section.label || ''} ${item.label}`}
                onSelect={() => {
                  onOpenChange(false)
                  navigate(item.to)
                }}
                className="gap-3 text-[15px]"
              >
                <item.icon className="text-slate-500" aria-hidden="true" />
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  )
}
