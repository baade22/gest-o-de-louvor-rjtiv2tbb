import fs from 'fs'
import path from 'path'
import os from 'os'
import type { AgentConfig } from './types.js'

const CONFIG_FILE = path.join(process.cwd(), 'agent.config.json')

export const DEFAULT_CONFIG: AgentConfig = {
  saasUrl:
    process.env.LOUVORFLOW_URL || 'https://gestao.ibmaldeia.com.br',
  agentId: '',
  agentToken: '',
  churchId: '',
  churchName: '',
  machineName: os.hostname() || 'PC-Igreja',
  holyricsHost: '127.0.0.1',
  holyricsPort: 8091,
  holyricsToken: '',
  agentWebPort: 8765,
  pollIntervalMs: 2500,
  heartbeatIntervalMs: 15000,
  holyricsMediaPath:
    process.platform === 'win32'
      ? 'C:\\Holyrics\\Holyrics\\files\\media'
      : path.join(os.homedir(), 'Holyrics', 'files', 'media'),
  maxDownloadSizeBytes: 150 * 1024 * 1024, // 150MB padrão
  downloadTimeoutMs: 300000, // 5 minutos
}

export function loadConfig(): AgentConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf-8')
      const parsed = JSON.parse(raw)
      return withInstallerUrl({ ...DEFAULT_CONFIG, ...parsed })
    }
  } catch (err: any) {
    console.error('[AgentConfig] Erro ao carregar agent.config.json:', err.message)
  }
  return withInstallerUrl({ ...DEFAULT_CONFIG })
}

/**
 * Instalado pelo LouvorFlow-Agent-Setup.exe, o servidor é sempre o do instalador (produção ou
 * teste), mesmo que a configuração importada do Agent antigo aponte para outro endereço.
 */
export function withInstallerUrl(config: AgentConfig): AgentConfig {
  const url = process.env.LOUVORFLOW_URL
  if (process.env.LOUVORFLOW_SUPERVISIONADO === '1' && url) return { ...config, saasUrl: url }
  return config
}

export function saveConfig(updates: Partial<AgentConfig>): AgentConfig {
  const current = loadConfig()
  const merged: AgentConfig = { ...current, ...updates }
  try {
    // Permissão restrita (apenas o usuário local pode ler/escrever)
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    })
  } catch (err: any) {
    console.error('[AgentConfig] Erro ao salvar agent.config.json:', err.message)
  }
  return merged
}
