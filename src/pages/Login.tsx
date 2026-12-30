import React, { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { AudioLines, Lock, Mail, Eye, EyeOff, AlertCircle, ArrowRight, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotSent, setForgotSent] = useState(false)

  const { login, loginWithCode } = useAuth()
  // 2FA (red team 2026-12-29): quem é MASTER ou mexe no Financeiro recebe um código no WhatsApp
  // (ou por e-mail, se o WhatsApp não der)
  const [mfa, setMfa] = useState<{
    mfaId: string
    otpId: string
    channel: string
    to: string
  } | null>(null)
  const [code, setCode] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  const { toast } = useToast()

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/dashboard'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!email || !password) {
      setError('Por favor preencha seu e-mail e senha.')
      return
    }

    setIsSubmitting(true)
    try {
      await login(email, password)
      toast({
        title: 'Bem-vindo de volta!',
        description: 'Login realizado com sucesso.',
      })
      navigate(from, { replace: true })
    } catch (err: unknown) {
      const res = err as {
        status?: number
        response?: { mfaId?: string; message?: string }
      }
      const mfaId = res?.response?.mfaId
      if (mfaId) {
        try {
          const otp = await pb.collection('users').requestOTP(email)
          // O servidor manda o código em segundo plano: pergunta algumas vezes por onde foi
          let channel = ''
          let to = ''
          for (let i = 0; i < 8 && !channel; i++) {
            await new Promise((r) => setTimeout(r, 700))
            try {
              const sent = await pb.send<{ channel?: string; to?: string }>(
                '/backend/v1/auth/otp-sent',
                { query: { otp: otp.otpId } },
              )
              channel = sent.channel || ''
              to = sent.to || ''
            } catch (_) {
              // tenta de novo; sem resposta, a tela diz "WhatsApp ou e-mail"
            }
          }
          setMfa({ mfaId, otpId: otp.otpId, channel, to })
          setCode('')
        } catch (_) {
          setError('Não deu para mandar o código agora. Tente de novo em instantes.')
        }
      } else if (res?.status === 429) {
        setError(res.response?.message || 'Muitas tentativas. Aguarde alguns minutos.')
      } else {
        setError('E-mail ou senha inválidos. Verifique suas credenciais.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!mfa) return
    setError(null)
    setIsSubmitting(true)
    try {
      await loginWithCode(mfa.otpId, code.replace(/\s/g, ''), mfa.mfaId)
      toast({
        title: 'Bem-vindo de volta!',
        description: 'Login realizado com sucesso.',
      })
      navigate(from, { replace: true })
    } catch (_) {
      setError('Código errado ou vencido. Confira a mensagem ou volte e entre de novo.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const [forgotSending, setForgotSending] = useState(false)
  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    const target = forgotEmail.trim()
    if (!target) return
    setForgotSending(true)
    try {
      // O PocketBase responde igual exista ou não a conta: não revela quem tem cadastro.
      await pb.collection('users').requestPasswordReset(target)
    } catch (_) {
      // Mesmo em erro, a resposta na tela é a mesma.
    } finally {
      setForgotSending(false)
      setForgotSent(true)
    }
  }

  return (
    <div className="min-h-dvh flex items-center justify-center bg-[radial-gradient(ellipse_at_top,_#eef3fa,_#f8fafc_60%,_#f1f5f9)] p-4 sm:p-6">
      <div className="w-full max-w-md">
        {/* Brand header */}
        <div className="text-center mb-8">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-teal-700 text-white shadow-xl shadow-teal-700/20 mb-4">
            <AudioLines className="h-7 w-7" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Louvor<span className="text-teal-700">Flow</span>
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Gestão da igreja: cultos, pessoas, eventos e financeiro
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xl shadow-slate-200/50 p-6 sm:p-8">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-slate-900">Acesse sua conta</h2>
            <p className="text-xs text-slate-500 mt-1">
              Entre com o e-mail e a senha que você recebeu da sua igreja.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-xl bg-red-50 p-3.5 text-sm text-red-700 border border-red-200"
            >
              <AlertCircle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
              <div className="leading-tight">{error}</div>
            </div>
          )}

          {mfa ? (
            <form onSubmit={handleCode} className="space-y-4">
              <p className="text-sm text-slate-700">
                {mfa.channel === 'whatsapp' ? (
                  <>
                    Mandamos um código no seu WhatsApp <strong>{mfa.to}</strong>.
                  </>
                ) : mfa.channel === 'email' ? (
                  <>
                    Mandamos um código para o seu e-mail <strong>{mfa.to || email}</strong>.
                  </>
                ) : (
                  <>Mandamos um código no seu WhatsApp ou no seu e-mail.</>
                )}{' '}
                Digite abaixo para entrar. Ele vale por 5 minutos.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="otp-code" className="text-xs font-semibold text-slate-700">
                  Código de 6 números
                </Label>
                <Input
                  id="otp-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="h-11 rounded-xl border-slate-200 tracking-widest text-center text-lg"
                  required
                  autoFocus
                />
              </div>
              <Button
                type="submit"
                disabled={isSubmitting || code.trim().length < 4}
                className="w-full h-11 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold"
              >
                {isSubmitting ? 'Entrando…' : 'Entrar'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setMfa(null)
                  setCode('')
                  setError(null)
                }}
                className="w-full text-xs text-slate-500 hover:text-slate-700"
              >
                Voltar
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold text-slate-700">
                  E-mail
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="exemplo@igreja.com.br"
                    className="pl-10 h-11 rounded-xl border-slate-200 focus-visible:ring-teal-700"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-xs font-semibold text-slate-700">
                    Senha
                  </Label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotSent(false)
                      setForgotEmail(email)
                      setForgotPasswordOpen(true)
                    }}
                    className="-my-2 inline-flex min-h-[40px] items-center rounded-md px-1 text-sm text-teal-700 hover:text-teal-800 font-medium hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                  >
                    Esqueci minha senha
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pl-10 pr-12 h-11 rounded-xl border-slate-200 focus-visible:ring-teal-700"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold transition-all mt-2 shadow-md shadow-teal-700/20"
              >
                {isSubmitting ? (
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Entrando...</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2">
                    <span>Entrar</span>
                    <ArrowRight className="h-4 w-4" />
                  </div>
                )}
              </Button>
            </form>
          )}

          <div className="mt-6 pt-4 text-center border-t border-slate-100">
            <p className="text-xs text-slate-500">
              Não tem conta?{' '}
              <span className="font-medium text-slate-700">
                Fale com o administrador da sua igreja.
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Dialog Esqueci Senha */}
      <Dialog open={forgotPasswordOpen} onOpenChange={setForgotPasswordOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900">Recuperar Acesso</DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Digite o e-mail da sua conta. Mandamos um link para criar uma senha nova.
            </DialogDescription>
          </DialogHeader>

          {forgotSent ? (
            <div className="space-y-4 py-3">
              <div className="flex items-start gap-3 rounded-xl bg-teal-50 p-4 border border-teal-200 text-teal-800">
                <Info className="h-5 w-5 shrink-0 text-teal-700 mt-0.5" />
                <div className="text-sm">
                  <p className="font-semibold">Link enviado!</p>
                  <p className="mt-1 text-xs text-teal-700">
                    Se houver uma conta com o e-mail <strong>{forgotEmail}</strong>, mandamos um
                    link para criar uma senha nova. Ele vale por 24 horas. Olhe também a caixa de
                    spam. Em caso de dúvidas, fale com o administrador da sua igreja.
                  </p>
                </div>
              </div>
              <Button
                onClick={() => setForgotPasswordOpen(false)}
                className="w-full bg-teal-700 hover:bg-teal-800 text-white rounded-xl"
              >
                Entendi, voltar ao login
              </Button>
            </div>
          ) : (
            <form onSubmit={handleForgotPassword} className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="forgot-email" className="text-xs font-semibold text-slate-700">
                  Seu E-mail
                </Label>
                <Input
                  id="forgot-email"
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="seu.email@igreja.com.br"
                  className="rounded-xl border-slate-200"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForgotPasswordOpen(false)}
                  className="rounded-xl"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={forgotSending}
                  className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white"
                >
                  {forgotSending ? 'Enviando…' : 'Enviar link'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
