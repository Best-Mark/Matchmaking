import { createRouter, createWebHistory } from 'vue-router'
import { getToken, currentUser } from '../utils/auth'

const routes = [
  { path: '/', redirect: '/discover' },
  { path: '/login', component: () => import('../views/Login.vue'), meta: { public: true, standalone: true } },
  { path: '/discover', component: () => import('../views/Discover.vue'), meta: { guest: true } },
  { path: '/profile/:id', component: () => import('../views/ProfileView.vue'), meta: { guest: true } },
  { path: '/feed', component: () => import('../views/Feed.vue'), meta: { guest: true } },
  { path: '/arrangements', component: () => import('../views/Arrangements.vue') },
  { path: '/activities', component: () => import('../views/Activities.vue'), meta: { guest: true } },
  { path: '/rankings', component: () => import('../views/Rankings.vue'), meta: { guest: true } },
  { path: '/notifications', component: () => import('../views/Notifications.vue') },
  { path: '/me', component: () => import('../views/Me.vue'), meta: { guest: true } },
  { path: '/me/account', component: () => import('../views/AccountProfile.vue') },
  { path: '/me/profile', component: () => import('../views/ProfileEdit.vue') },
  { path: '/me/personality', component: () => import('../views/Personality.vue') },
  { path: '/me/membership', component: () => import('../views/Membership.vue') },
  { path: '/me/credits', component: () => import('../views/Credits.vue') },
  { path: '/me/become-matchmaker', component: () => import('../views/BecomeMatchmaker.vue') },
  { path: '/circle', component: () => import('../views/Circle.vue'), meta: { roles: ['matchmaker'] } },
  { path: '/earnings', component: () => import('../views/Earnings.vue'), meta: { roles: ['seeker', 'matchmaker'] } },
  { path: '/distribution', redirect: () => {
    const u = currentUser()
    if (u?.role === 'matchmaker') return '/circle'
    if (u?.can_distribute) return '/earnings'
    return '/me'
  } },
  { path: '/workbench', component: () => import('../views/Workbench.vue'), meta: { roles: ['matchmaker'] } },
  { path: '/admin', component: () => import('../views/Admin.vue'), meta: { adminOnly: true, standalone: true } },
  { path: '/org/login', component: () => import('../views/OrgLogin.vue'), meta: { public: true, standalone: true } },
  { path: '/org', component: () => import('../views/OrgConsole.vue'), meta: { standalone: true } }
]

const router = createRouter({ history: createWebHistory(), routes })

router.beforeEach((to, from, next) => {
  if (to.meta.public || to.meta.guest) return next()
  if (!getToken()) return next('/login?redirect=' + encodeURIComponent(to.fullPath))
  const u = currentUser()
  if (to.meta.roles && (!u || !to.meta.roles.includes(u.role))) return next('/me')
  if (to.meta.adminOnly && (!u || !u.is_admin)) return next('/me')
  next()
})

export default router
