import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './styles/base.css'
import './styles/desktop.css'
import { consumeHashToken } from './utils/auth'

consumeHashToken()
createApp(App).use(router).mount('#app')
