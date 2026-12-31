import { loadConfig } from './config.js'
import { LouvorFlowAgent } from './agent.js'
import { startAgentWebServer } from './server.js'

/** Instalado pelo LouvorFlow-Agent-Setup.exe, o Agent roda sob o atualizador automático. */
const SUPERVISED = process.env.LOUVORFLOW_SUPERVISIONADO === '1'

/** Espera os comandos em andamento (até 5 min) e encerra. Usado antes de atualizar. */
function gracefulExit(agent: LouvorFlowAgent, reason: string) {
  console.log(`\n[Agent] ${reason}`)
  agent.stop()
  const deadline = Date.now() + 5 * 60 * 1000
  const check = () => {
    if (!agent.isBusy() || Date.now() > deadline) process.exit(0)
    setTimeout(check, 500)
  }
  check()
}

async function main() {
  console.log('====================================================')
  console.log('      LouvorFlow Agent v0.0.52 — Holyrics Bridge    ')
  console.log('====================================================')

  const config = loadConfig()
  console.log(`[Config] SaaS URL: ${config.saasUrl}`)
  console.log(`[Config] Holyrics API: http://${config.holyricsHost}:${config.holyricsPort}`)
  console.log(`[Config] Máquina: ${config.machineName}`)
  if (SUPERVISED) console.log('[Config] Atualização automática ligada (instalador).')

  const agent = new LouvorFlowAgent(config)

  // Painel local primeiro: se a porta já estiver em uso (outro Agent aberto), sai sem
  // buscar comandos, para nunca haver dois Agents executando o mesmo comando.
  const webPort = config.agentWebPort || 8765
  startAgentWebServer(agent, webPort, () => agent.start())

  process.on('SIGINT', () => {
    console.log('\n[Agent] Encerrando...')
    agent.stop()
    process.exit(0)
  })

  process.on('SIGTERM', () => gracefulExit(agent, 'Finalizando processo...'))

  // Pedido do atualizador: terminar o que está fazendo e sair para a versão nova entrar.
  process.on('message', (msg: any) => {
    if (msg && msg.tipo === 'encerrar') gracefulExit(agent, 'Encerrando para atualizar...')
  })
  // Se o atualizador cair, o Agent não fica órfão (ele será aberto de novo pelo atualizador).
  process.on('disconnect', () => {
    if (SUPERVISED) gracefulExit(agent, 'Atualizador fechou; encerrando.')
  })
}

main().catch((err) => {
  console.error('[Agent Fatal]', err)
  process.exit(1)
})
