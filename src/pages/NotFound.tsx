/* Página 404: endereço que não existe no sistema. */
import { Link, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { Compass } from 'lucide-react'

const NotFound = () => {
  const location = useLocation()

  useEffect(() => {
    console.error('Página não encontrada:', location.pathname)
  }, [location.pathname])

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-6">
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Compass className="h-7 w-7 text-slate-600" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Página não encontrada</h1>
        <p className="mt-2 text-base text-slate-600">
          O endereço pode ter mudado ou o link está incompleto. Nada foi alterado.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-lg bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
        >
          Voltar para o início
        </Link>
      </div>
    </main>
  )
}

export default NotFound
