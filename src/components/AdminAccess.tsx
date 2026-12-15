import { SignInButton, useAuth } from '@clerk/nextjs'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { api } from '~/utils/api'
import { PUBLIC_NAME } from '~/utils/brand'

type Props = { children: (viewerId: string) => ReactNode }

export default function AdminAccess({ children }: Props) {
  const { isLoaded, isSignedIn, userId } = useAuth()
  if (!isLoaded) return <p role="status">On vérifie ta connexion…</p>
  if (!isSignedIn)
    return (
      <section className="admin-panel" aria-labelledby="admin-signin-title">
        <h2 id="admin-signin-title">Connecte-toi pour continuer.</h2>
        <p>Seul le compte administrateur peut accéder à cette page.</p>
        <SignInButton mode="redirect">
          <button className="button button-primary" type="button">
            Me connecter
          </button>
        </SignInButton>
      </section>
    )
  return (
    <AdminSession key={userId} userId={userId}>
      {children}
    </AdminSession>
  )
}

function AdminSession({ userId, children }: Props & { userId: string }) {
  const me = api.app.me.useQuery(
    { viewerId: userId },
    {
      enabled: Boolean(userId),
      retry: false,
      refetchOnMount: 'always',
    }
  )
  // A cached role from a previous account must never reveal this form.
  const allowed = me.isFetchedAfterMount && me.data?.isAdmin === true
  if (me.error) {
    return (
      <section className="admin-panel error-message" role="alert">
        <p>{me.error.message}</p>
        <button
          className="button"
          type="button"
          onClick={() => void me.refetch()}
        >
          Réessayer
        </button>
      </section>
    )
  }

  if (!me.isFetchedAfterMount || me.isPending) {
    return <p role="status">On vérifie tes droits…</p>
  }

  if (!allowed) {
    return (
      <section className="admin-panel" aria-labelledby="admin-denied-title">
        <h2 id="admin-denied-title">
          Cette page est réservée à {PUBLIC_NAME}.
        </h2>
        <p>
          Tu peux suivre les résultats et poser tes pronostics depuis le jeu.
        </p>
        <Link href="/" className="button button-primary">
          Retourner jouer
        </Link>
      </section>
    )
  }

  return children(userId)
}
