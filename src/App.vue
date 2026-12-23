<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useDisplay, useTheme } from 'vuetify'
import { useRoute } from 'vue-router'
import { useSourcesStore } from '@/stores/sources'
import { useUiStore } from '@/stores/ui'
import ImportManager from '@/components/ImportManager.vue'
import UpdatePrompt from '@/components/UpdatePrompt.vue'

const sources = useSourcesStore()
const ui = useUiStore()
const theme = useTheme()
const route = useRoute()
const { mdAndUp } = useDisplay()
const loadError = ref<string | null>(null)

const NAV = [
  { to: '/dashboard', title: 'Dashboard', icon: 'mdi-view-dashboard-outline', activeIcon: 'mdi-view-dashboard' },
  { to: '/movements', title: 'Listado', icon: 'mdi-format-list-bulleted', activeIcon: 'mdi-format-list-bulleted-square' },
  { to: '/categories', title: 'Categorías', icon: 'mdi-tag-multiple-outline', activeIcon: 'mdi-tag-multiple' },
  { to: '/sources', title: 'Archivos', icon: 'mdi-file-table-box-multiple-outline', activeIcon: 'mdi-file-table-box-multiple' },
]

watch(
  () => ui.theme,
  (name) => theme.change(name),
  { immediate: true },
)

const pageTitle = computed(() => (route.meta.title as string | undefined) ?? '')
watch(pageTitle, (t) => (document.title = t ? `${t} · Movimientos bancarios` : 'Movimientos bancarios'), { immediate: true })

onMounted(async () => {
  try {
    await sources.load()
  } catch (e) {
    loadError.value = `No se pudieron cargar los datos guardados: ${e instanceof Error ? e.message : String(e)}`
  }
})
</script>

<template>
  <v-app>
    <v-navigation-drawer v-if="mdAndUp" permanent :rail="false" width="248" class="app-drawer" border="0">
      <div class="d-flex align-center ga-3 px-5 py-6">
        <v-avatar color="primary" rounded="lg" size="40">
          <v-icon icon="mdi-chart-timeline-variant" />
        </v-avatar>
        <div>
          <div class="text-subtitle-1 font-weight-bold lh-1">Movimientos</div>
          <div class="text-caption text-medium-emphasis">Bancarios · local</div>
        </div>
      </div>
      <v-list nav density="comfortable" class="px-3" color="primary" data-testid="nav">
        <v-list-item
          v-for="item in NAV"
          :key="item.to"
          :to="item.to"
          :title="item.title"
          rounded="lg"
          class="mb-1"
          :data-testid="`nav-${item.to.slice(1)}`"
        >
          <template #prepend="{ isActive }">
            <v-icon :icon="isActive ? item.activeIcon : item.icon" />
          </template>
        </v-list-item>
      </v-list>
      <template #append>
        <div class="pa-4">
          <v-sheet rounded="lg" color="primary" variant="tonal" class="pa-3 text-caption d-flex ga-2 align-start">
            <v-icon icon="mdi-shield-lock-outline" size="18" class="mt-1" />
            <span>Tus datos nunca salen de este navegador.</span>
          </v-sheet>
        </div>
      </template>
    </v-navigation-drawer>

    <v-app-bar flat class="app-bar" density="comfortable">
      <template v-if="!mdAndUp" #prepend>
        <v-avatar color="primary" rounded="lg" size="32" class="ml-2">
          <v-icon icon="mdi-chart-timeline-variant" size="20" />
        </v-avatar>
      </template>
      <v-app-bar-title class="font-weight-bold">{{ pageTitle }}</v-app-bar-title>
      <template #append>
        <v-tooltip :text="ui.theme === 'dark' ? 'Tema claro' : 'Tema oscuro'" location="bottom">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              :icon="ui.theme === 'dark' ? 'mdi-white-balance-sunny' : 'mdi-weather-night'"
              variant="text"
              :aria-label="ui.theme === 'dark' ? 'Activar tema claro' : 'Activar tema oscuro'"
              data-testid="theme-toggle"
              @click="ui.toggleTheme()"
            />
          </template>
        </v-tooltip>
      </template>
    </v-app-bar>

    <v-main class="app-main">
      <v-container fluid class="app-container">
        <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">{{ loadError }}</v-alert>
        <div v-if="!sources.loaded && !loadError" class="d-flex justify-center py-16">
          <v-progress-circular indeterminate color="primary" size="48" />
        </div>
        <router-view v-else v-slot="{ Component, route: r }">
          <div class="page-stage">
            <transition name="page">
              <component :is="Component" :key="r.path" />
            </transition>
          </div>
        </router-view>
      </v-container>
    </v-main>

    <v-bottom-navigation v-if="!mdAndUp" grow color="primary" data-testid="bottom-nav">
      <v-btn v-for="item in NAV" :key="item.to" :to="item.to" :data-testid="`bnav-${item.to.slice(1)}`">
        <v-icon :icon="item.icon" />
        <span>{{ item.title }}</span>
      </v-btn>
    </v-bottom-navigation>

    <ImportManager />
    <UpdatePrompt />
  </v-app>
</template>

<style scoped>
.app-container {
  max-width: 1440px;
  padding-top: 8px;
  padding-bottom: 32px;
}
.app-bar {
  background: rgb(var(--v-theme-background)) !important;
}
.app-drawer {
  background: rgb(var(--v-theme-surface));
  border-right: 1px solid rgba(var(--v-border-color), 0.08) !important;
}
.lh-1 {
  line-height: 1.1;
}
</style>
