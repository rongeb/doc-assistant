// npm run admin:create -- prenom@exemple.fr "Nom affiché"
// Affiche un lien à usage unique : aucun mot de passe ne passe par la ligne de commande.
import pg from 'pg'
import { accountUrl } from '../src/auth/links.ts'
import { createAccountLink, normalizeEmail } from '../src/auth/users.ts'
import { loadConfig } from '../src/config.ts'
import { recordEvent } from '../src/db/events.ts'

const [email, name = email] = process.argv.slice(2)
if (!email?.includes('@')) {
  console.error('Usage: npm run admin:create -- <email> [name]')
  process.exit(1)
}
const config = loadConfig()
const db = new pg.Pool({ connectionString: config.DATABASE_URL })
try {
  const { rows: [user] } = await db.query(
    `INSERT INTO users (email, name, role) VALUES ($1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin', disabled = false RETURNING id`, [normalizeEmail(email), name])
  await recordEvent(db, null, 'admin_created', user.id)
  console.log(`Open this link within 3 days to activate the account (once only):\n${accountUrl(config.PUBLIC_URL, await createAccountLink(db, user.id, 'invitation'))}`)
} finally {
  await db.end()
}
