import { useEffect, useState } from 'react'
import { listReconcileStarts } from '@/services/finance'
import type { ReconcileStarts } from '@/lib/realizedBalance'
import type { FinAccount } from '@/types/finance'

/** Início da conciliação de cada conta bancária (para o saldo só do que foi conciliado). */
export function useReconcileStarts(
  churchId: string | undefined,
  accounts: Pick<FinAccount, 'id' | 'kind'>[],
  reloadKey: unknown = 0,
) {
  return useReconcileStartsState(churchId, accounts, reloadKey).starts
}

/** O mesmo, dizendo também se já carregou (a impressão automática espera). */
export function useReconcileStartsState(
  churchId: string | undefined,
  accounts: Pick<FinAccount, 'id' | 'kind'>[],
  reloadKey: unknown = 0,
) {
  const [starts, setStarts] = useState<ReconcileStarts>({})
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const ids = accounts
    .filter((a) => a.kind !== 'CAIXA')
    .map((a) => a.id)
    .sort()
    .join(',')
  useEffect(() => {
    if (!churchId || !ids) return
    let alive = true
    listReconcileStarts(churchId, ids.split(','))
      .then((s) => {
        if (!alive) return
        setStarts(s)
        setFailed(false)
      })
      .catch((err) => {
        console.error('Erro ao carregar o início da conciliação:', err)
        if (alive) setFailed(true)
      })
      .finally(() => alive && setLoadedFor(ids))
    return () => {
      alive = false
    }
  }, [churchId, ids, reloadKey])
  return { starts, loaded: !ids || loadedFor === ids, failed }
}
