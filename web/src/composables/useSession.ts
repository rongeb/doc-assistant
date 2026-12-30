import { computed, readonly, shallowRef } from 'vue'
import * as accounts from '../services/accounts.ts'
import { setSessionLostHandler } from '../services/http.ts'

// Partagé par toute l'application : il n'y a qu'une session
const session = shallowRef<accounts.Session | null>(null)
let loading: Promise<void> | undefined

const user = computed(() => session.value?.user ?? null)
const setUser = (value: accounts.SessionUser | null) => { if (session.value) session.value = { ...session.value, user: value } }
setSessionLostHandler(() => setUser(null))

/** Le serveur seul décide des droits ; ceci ne sert qu'à afficher les bons écrans. */
export function useSession() {
  function load(): Promise<void> {
    loading ??= accounts.fetchSession().then((s) => { session.value = s }, () => { loading = undefined })
    return loading
  }
  async function login(email: string, password: string) {
    const signedIn = await accounts.login(email, password)
    await load()
    setUser(signedIn)
  }
  async function logout() {
    await accounts.logout()
    setUser(null)
  }
  async function setAutoApprove(enabled: boolean) {
    await accounts.saveAutoApprove(enabled)
    if (user.value) setUser({ ...user.value, autoApprove: enabled })
  }
  return { session: readonly(session), user, load, login, logout, setAutoApprove }
}
