import { createTransport } from 'nodemailer'
import type { Locale } from '../locales.ts'
import type { LinkPurpose } from './users.ts'

export interface Mail { to: string; purpose: LinkPurpose; locale: Locale; url: string }
export interface Mailer { send(mail: Mail): Promise<void> }

const TEXTS: Record<Locale, Record<LinkPurpose, { subject: string; body: (url: string) => string }>> = {
  en: {
    invitation: {
      subject: 'Your account',
      body: (url) => `An account has been created for you. Open this link to activate it (valid for 3 days, once only):\n\n${url}\n`,
    },
    reset: {
      subject: 'Reset your password',
      body: (url) => `Open this link to choose a new password (valid for 1 hour, once only):\n\n${url}\n\nIf you did not ask for it, ignore this message.\n`,
    },
  },
  fr: {
    invitation: {
      subject: 'Votre compte',
      body: (url) => `Un compte a été créé pour vous. Ouvrez ce lien pour l'activer (valable 3 jours, une seule fois) :\n\n${url}\n`,
    },
    reset: {
      subject: 'Réinitialiser votre mot de passe',
      body: (url) => `Ouvrez ce lien pour choisir un nouveau mot de passe (valable 1 heure, une seule fois) :\n\n${url}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n`,
    },
  },
}

/** Sans serveur d'envoi configuré, renvoie null : l'administrateur transmet alors les liens lui-même. */
export function createMailer(smtpUrl: string, from: string): Mailer | null {
  if (!smtpUrl) return null
  const transport = createTransport(smtpUrl)
  return {
    async send({ to, purpose, locale, url }) {
      const { subject, body } = TEXTS[locale][purpose]
      await transport.sendMail({ from, to, subject, text: body(url) })
    },
  }
}
