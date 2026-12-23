import { createRouter, createWebHashHistory } from 'vue-router'

export const routes = [
  { path: '/', redirect: '/dashboard' },
  { path: '/dashboard', name: 'dashboard', component: () => import('@/views/DashboardView.vue'), meta: { title: 'Dashboard' } },
  { path: '/movements', name: 'movements', component: () => import('@/views/MovementsView.vue'), meta: { title: 'Listado' } },
  { path: '/categories', name: 'categories', component: () => import('@/views/CategoriesView.vue'), meta: { title: 'Categorías' } },
  { path: '/sources', name: 'sources', component: () => import('@/views/SourcesView.vue'), meta: { title: 'Archivos importados' } },
  { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
})
