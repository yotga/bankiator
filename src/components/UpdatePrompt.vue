<script setup lang="ts">
import { useRegisterSW } from 'virtual:pwa-register/vue'

// Registra el service worker (precache de toda la app para uso sin conexión).
const { needRefresh, offlineReady, updateServiceWorker } = useRegisterSW({ immediate: true })
</script>

<template>
  <v-snackbar v-model="offlineReady" :timeout="4000" color="surface-variant" location="bottom" data-testid="offline-ready">
    <v-icon icon="mdi-wifi-off" start />La aplicación ya puede usarse sin conexión.
  </v-snackbar>
  <v-snackbar v-model="needRefresh" :timeout="-1" color="primary" location="bottom" data-testid="update-available">
    Hay una nueva versión disponible.
    <template #actions>
      <v-btn variant="text" @click="needRefresh = false">Más tarde</v-btn>
      <v-btn variant="flat" color="surface" @click="updateServiceWorker(true)">Actualizar</v-btn>
    </template>
  </v-snackbar>
</template>
