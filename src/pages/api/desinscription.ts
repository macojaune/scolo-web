import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { env } from '~/env'
import { assertLocalRequest } from '~/server/auth'
import { getDatabaseClient } from '~/server/db'
import { unsubscribe } from '~/server/mail/preferences'

// Never mutate on a link preview. Support both the confirmation form and RFC 8058 POSTs.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'")
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  const page = (content: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>Emails · BÈT a milpat</title>
    <style>body{background:black;color:white;font:18px/1.6 system-ui;margin:12vh auto;padding:24px;max-width:560px}
    strong,a{color:#facc15}button{background:#facc15;color:black;font:inherit;font-weight:bold;border:0;border-radius:6px;padding:12px 20px;cursor:pointer}</style>
    </head><body><main><strong>BÈT a milpat</strong>${content}<p><a href="/">Retour au jeu</a></p></main></body></html>`
  try { assertLocalRequest(req) } catch { return res.status(403).end() }
  const id = z.string().uuid().safeParse(req.query.code)
  if (!id.success) return res.status(400).send(page('<p>Lien incomplet. Utilise celui de ton email.</p>'))
  if (req.method === 'GET') return res.status(200).send(page(`<h1>Arrêter ces emails ?</h1>
    <p>Tu ne recevras plus les emails de nouvelle apparition. Tes paris et tes points restent inchangés.</p>
    <form method="post"><button type="submit">Me désinscrire</button></form>`))
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).end() }
  try {
    await unsubscribe(getDatabaseClient(env), id.data)
    return res.status(200).send(page('<h1>Désinscription enregistrée</h1><p>Tu peux revoir tes choix dans le jeu à tout moment.</p>'))
  } catch {
    return res.status(503).send(page('<p>Impossible de te désinscrire pour le moment. Réessaie ou écris à hello@macojaune.com.</p>'))
  }
}
