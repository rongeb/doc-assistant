import { watch } from 'vue'
import { createRouter, createWebHistory, type RouteLocationNormalized } from 'vue-router'
import { useSession } from './composables/useSession.ts'
import AssistantPage from './pages/AssistantPage.vue'
import type { Role } from './services/accounts.ts'

declare module 'vue-router' {
  interface RouteMeta { roles?: Role[]; wide?: boolean }
}

const roles: Role[] = ['contributor', 'admin']

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: AssistantPage },
    // chargées à la demande : les visiteurs n'en ont pas besoin
    { path: '/login', component: () => import('./pages/LoginPage.vue') },
    { path: '/forgot-password', component: () => import('./pages/ForgotPasswordPage.vue') },
    { path: '/activate', component: () => import('./pages/ActivatePage.vue') },
    { path: '/account', component: () => import('./pages/AccountPage.vue'), meta: { roles } },
    { path: '/documents', component: () => import('./pages/DocumentsPage.vue'), meta: { roles } },
    { path: '/documents/search', component: () => import('./pages/SearchPage.vue'), meta: { roles } },
    { path: '/documents/guide', component: () => import('./pages/DocumentGuidePage.vue'), meta: { roles } },
    { path: '/documents/:id', component: () => import('./pages/RevisionPage.vue'), props: true, meta: { roles, wide: true } },
    { path: '/categories', component: () => import('./pages/CategoriesPage.vue'), meta: { roles: ['admin'] } },
    { path: '/quality', component: () => import('./pages/QualityPage.vue'), meta: { roles: ['admin'] } },
    { path: '/users', component: () => import('./pages/UsersPage.vue'), meta: { roles: ['admin'] } },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
})

const { user, load } = useSession()

/** La page demandée est retenue, pour y revenir une fois connecté. */
const toLogin = (from: RouteLocationNormalized) => ({ path: '/login', query: { redirect: from.fullPath } })

router.beforeEach(async (to) => {
  if (!to.meta.roles) return
  await load()
  if (!user.value) return toLogin(to)
  if (!to.meta.roles.includes(user.value.role)) return '/documents'
})

// Session perdue en cours de route
watch(user, (now) => {
  const current = router.currentRoute.value
  if (!now && current.meta.roles) void router.push(toLogin(current))
})
