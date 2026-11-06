import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query'
import App from './App'
import { LivePage } from './pages/LivePage'
import './styles.css'
import './typography.css'
const router=createRouter({history:createWebHistory(),routes:[
  {path:'/',component:LivePage},
  {path:'/live',component:LivePage},
  {path:'/projects/:projectId/simulations/:runId',component:()=>import('./pages/SimulationConsolePage').then(module=>module.SimulationConsolePage)},
  {path:'/:pathMatch(.*)*',redirect:'/'},
]})
const queryClient=new QueryClient({defaultOptions:{queries:{retry:1,refetchOnWindowFocus:false,staleTime:15000}}})
createApp(App).use(createPinia()).use(router).use(VueQueryPlugin,{queryClient}).mount('#root')
