import './assets/main.css'
import ui from '@nuxt/ui/vue-plugin'
import { createApp } from 'vue'
import App from './App.vue'
import { i18n } from './i18n.ts'
import { router } from './router.ts'

createApp(App).use(i18n).use(router).use(ui).mount('#app')
