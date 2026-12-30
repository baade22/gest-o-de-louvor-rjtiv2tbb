import React, { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { AudioLines, Check, ArrowRight, AlertCircle, Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'

// Página do link "Criar minha senha" (e-mail de "Esqueci a senha" e de boas-vindas de quem é
// cadastrado em Músicos). Antes o link ia para o painel /_/ do PocketBase.
export default function ResetPassword() {
  const { token } = useParams<{ token: string }>()
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasMinLength = password.length >= 8
  const hasLetter = /[A-Za-z]/.test(password)
  const hasNumber = /\d/.test(password)
  const matches = password !== '' && password === passwordConfirm
  const valid = hasMinLength && hasLetter && hasNumber && matches

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token || !valid) return
    setSending(true)
    setError(null)
    try {
      await pb.collection('users').confirmPasswordReset(token, password, passwordConfirm)
      setDone(true)
    } catch (_) {
      setError(
        'Este link venceu ou já foi usado. Peça outro em "Esqueci a senha" na tela de login.',
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 py-8">
      <Card className="max-w-md w-full rounded-2xl border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-teal-700 p-6 text-white text-center">
          <div className="h-12 w-12 rounded-xl bg-white/10 flex items-center justify-center mx-auto mb-3">
            <AudioLines className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-2xl font-black tracking-tight">LouvorFlow</h1>
          <p className="text-teal-100 text-xs mt-1">Criar ou trocar a senha</p>
        </div>

        {done ? (
          <CardContent className="p-6 text-center space-y-4">
            <div className="h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <Check className="h-8 w-8" />
            </div>
            <CardTitle className="text-xl font-bold text-slate-900">Senha criada!</CardTitle>
            <CardDescription className="text-slate-600">
              Agora entre com o seu e-mail e a senha nova.
            </CardDescription>
            <Link to="/login">
              <Button className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 text-white gap-2 font-semibold">
                Entrar
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </CardContent>
        ) : (
          <form onSubmit={submit}>
            <CardHeader className="pt-6 pb-2">
              <CardTitle className="text-lg font-bold text-slate-900">Sua senha nova</CardTitle>
              <CardDescription className="text-xs text-slate-600">
                Só você sabe esta senha. Ninguém da igreja tem acesso a ela.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="pass" className="text-xs font-semibold text-slate-700">
                    Senha nova
                  </Label>
                  <button
                    type="button"
                    onClick={() => setShow(!show)}
                    className="text-[11px] text-teal-700 hover:text-teal-800 flex items-center gap-1"
                  >
                    {show ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    {show ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
                <Input
                  id="pass"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo de 8 caracteres (letras e números)"
                  autoComplete="new-password"
                  className="rounded-xl text-xs"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pass-confirm" className="text-xs font-semibold text-slate-700">
                  Repita a senha
                </Label>
                <Input
                  id="pass-confirm"
                  type={show ? 'text' : 'password'}
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  autoComplete="new-password"
                  className="rounded-xl text-xs"
                  required
                />
              </div>
              <ul className="space-y-1 text-[11px]">
                {[
                  [hasMinLength, 'Mínimo de 8 caracteres'],
                  [hasLetter, 'Pelo menos uma letra'],
                  [hasNumber, 'Pelo menos um número'],
                  [matches, 'As duas senhas iguais'],
                ].map(([ok, label]) => (
                  <li
                    key={String(label)}
                    className={ok ? 'text-emerald-700 font-semibold' : 'text-slate-500'}
                  >
                    {ok ? '✓ ' : '• '}
                    {label}
                  </li>
                ))}
              </ul>
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              <Button
                type="submit"
                disabled={!valid || sending}
                className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold"
              >
                {sending ? 'Salvando…' : 'Salvar senha'}
              </Button>
            </CardContent>
          </form>
        )}
      </Card>
    </div>
  )
}
