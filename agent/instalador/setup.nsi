; Instalador do LouvorFlow Agent para Windows (gerado por agent/instalador/construir.mjs).
; Instala só para o usuário atual (sem pedir administrador), em %LOCALAPPDATA%\LouvorFlow\Agent,
; e faz o Agent abrir sozinho, sem janela, sempre que esse usuário entrar no Windows.
; Depois disso o próprio Agent se atualiza pelo servidor do LouvorFlow.

Unicode true
!include "MUI2.nsh"

!ifndef VERSAO
  !error "Passe -DVERSAO=x.y.z"
!endif

Name "LouvorFlow Agent"
OutFile "${SAIDA}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\LouvorFlow\Agent"
SetCompressor /SOLID lzma
BrandingText "LouvorFlow Agent ${VERSAO}"
VIProductVersion "${VERSAO}.0"
VIAddVersionKey /LANG=1046 "ProductName" "LouvorFlow Agent"
VIAddVersionKey /LANG=1046 "FileDescription" "Instalador do LouvorFlow Agent (ponte com o Holyrics)"
VIAddVersionKey /LANG=1046 "FileVersion" "${VERSAO}"
VIAddVersionKey /LANG=1046 "ProductVersion" "${VERSAO}"
VIAddVersionKey /LANG=1046 "CompanyName" "LouvorFlow"
VIAddVersionKey /LANG=1046 "LegalCopyright" "LouvorFlow"

!define EXE "LouvorFlow Agent.exe"
!define CHAVE_RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define CHAVE_UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\LouvorFlowAgent"
!define PAINEL "http://127.0.0.1:8765"

!define MUI_WELCOMEPAGE_TITLE "Instalar o LouvorFlow Agent"
!define MUI_WELCOMEPAGE_TEXT "O LouvorFlow Agent liga o LouvorFlow ao Holyrics deste computador.$\r$\n$\r$\nEle vai abrir sozinho sempre que o Windows ligar, sem janela, e vai se atualizar sozinho. Você só instala uma vez.$\r$\n$\r$\nSe o Agent antigo (do arquivo .zip) estiver aberto numa janela preta, feche-o antes de continuar.$\r$\n$\r$\nServidor: ${SAAS_URL}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "LouvorFlow Agent instalado"
!define MUI_FINISHPAGE_TEXT "O Agent já está rodando. No painel que vai abrir, cole o token do Holyrics e conecte ao LouvorFlow com o código de 6 dígitos (só na primeira vez).$\r$\n$\r$\nPara abrir o painel depois: menu Iniciar → LouvorFlow → Painel do LouvorFlow Agent."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o painel do Agent agora"
!define MUI_FINISHPAGE_RUN_FUNCTION AbrirPainel
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Function AbrirPainel
  ExecShell "open" "${PAINEL}"
FunctionEnd

; Se já houver configuração do Agent antigo (zip) em um lugar comum, aproveita (token e pareamento).
!macro ImportarConfig PASTA
  IfFileExists "$INSTDIR\dados\agent.config.json" +3 0
  IfFileExists "${PASTA}\agent.config.json" 0 +2
  CopyFiles /SILENT "${PASTA}\agent.config.json" "$INSTDIR\dados\agent.config.json"
!macroend

Section "LouvorFlow Agent"
  ; Fecha a instalação anterior (só o executável do próprio Agent, nunca outros programas Node).
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Pop $0
  Sleep 1500

  SetOutPath "$INSTDIR"
  File "${ORIGEM}\${EXE}"
  File "${ORIGEM}\boot.cjs"
  File "${ORIGEM}\instalacao.json"
  File "${ORIGEM}\atual.json"
  SetOutPath "$INSTDIR\versoes\${VERSAO}"
  File /r "${ORIGEM}\versoes\${VERSAO}\*"
  CreateDirectory "$INSTDIR\dados"

  !insertmacro ImportarConfig "C:\LouvorFlow-Agent"
  !insertmacro ImportarConfig "$DESKTOP\LouvorFlow-Agent"
  !insertmacro ImportarConfig "$DESKTOP\LouvorFlow-Agent-0.0.51"
  !insertmacro ImportarConfig "$PROFILE\Downloads\LouvorFlow-Agent"
  !insertmacro ImportarConfig "$PROFILE\Downloads\LouvorFlow-Agent-0.0.51"

  ; Abre junto com o Windows (só este usuário)
  WriteRegStr HKCU "${CHAVE_RUN}" "LouvorFlow Agent" '"$INSTDIR\${EXE}" "$INSTDIR\boot.cjs"'

  ; Atalhos
  CreateDirectory "$SMPROGRAMS\LouvorFlow"
  WriteINIStr "$SMPROGRAMS\LouvorFlow\Painel do LouvorFlow Agent.url" "InternetShortcut" "URL" "${PAINEL}"
  WriteINIStr "$DESKTOP\Painel do LouvorFlow Agent.url" "InternetShortcut" "URL" "${PAINEL}"
  CreateShortCut "$SMPROGRAMS\LouvorFlow\Abrir o LouvorFlow Agent.lnk" "$INSTDIR\${EXE}" '"$INSTDIR\boot.cjs"'
  CreateShortCut "$SMPROGRAMS\LouvorFlow\Registros do Agent.lnk" "$INSTDIR\dados\logs"
  CreateShortCut "$SMPROGRAMS\LouvorFlow\Desinstalar o LouvorFlow Agent.lnk" "$INSTDIR\Desinstalar.exe"

  ; Desinstalação (Configurações → Aplicativos)
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  WriteRegStr HKCU "${CHAVE_UNINST}" "DisplayName" "LouvorFlow Agent"
  WriteRegStr HKCU "${CHAVE_UNINST}" "DisplayVersion" "${VERSAO}"
  WriteRegStr HKCU "${CHAVE_UNINST}" "Publisher" "LouvorFlow"
  WriteRegStr HKCU "${CHAVE_UNINST}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${CHAVE_UNINST}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${CHAVE_UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${CHAVE_UNINST}" "NoRepair" 1

  ; Abre agora
  Exec '"$INSTDIR\${EXE}" "$INSTDIR\boot.cjs"'
  Sleep 2500
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Pop $0
  Sleep 1500
  DeleteRegValue HKCU "${CHAVE_RUN}" "LouvorFlow Agent"
  DeleteRegKey HKCU "${CHAVE_UNINST}"
  Delete "$DESKTOP\Painel do LouvorFlow Agent.url"
  RMDir /r "$SMPROGRAMS\LouvorFlow"
  RMDir /r "$INSTDIR"
  RMDir "$LOCALAPPDATA\LouvorFlow"
SectionEnd
