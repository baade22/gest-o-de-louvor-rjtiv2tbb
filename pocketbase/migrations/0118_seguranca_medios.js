// Migração 0118: ajustes médios do red team de 2026-12-29.
//
// 1. Logs de requisição do PocketBase: guardam 30 dias (eram 5) e o id de quem fez cada pedido
//    (logAuthId). Junto com o audit_trail.js, dá para saber quem entrou e quem apagou o quê.
// 2. Trava de login por IP: 20 tentativas por minuto (era 30 a cada 10 segundos = 180/min).
//    O IP é o real de quem chama (o Caddy acrescenta no X-Forwarded-For; 0042). A trava por
//    e-mail (10 erradas = 15 min, 0085) continua.
//
// Rollback: volta os valores anteriores.

migrate(
  (app) => {
    const settings = app.settings()
    settings.logs.maxDays = 30
    settings.logs.logAuthId = true
    const rules = Array.isArray(settings.rateLimits.rules) ? settings.rateLimits.rules : []
    let found = false
    settings.rateLimits.rules = rules.map((r) => {
      if (r.label === '*:auth') {
        found = true
        return { label: '*:auth', audience: r.audience || '', duration: 60, maxRequests: 20 }
      }
      return r
    })
    if (!found) {
      settings.rateLimits.rules = settings.rateLimits.rules.concat([
        { label: '*:auth', audience: '', duration: 60, maxRequests: 20 },
      ])
    }
    app.save(settings)
  },
  (app) => {
    const settings = app.settings()
    settings.logs.maxDays = 5
    settings.logs.logAuthId = false
    const rules = Array.isArray(settings.rateLimits.rules) ? settings.rateLimits.rules : []
    settings.rateLimits.rules = rules.map((r) =>
      r.label === '*:auth'
        ? { label: '*:auth', audience: r.audience || '', duration: 10, maxRequests: 30 }
        : r,
    )
    app.save(settings)
  },
)
