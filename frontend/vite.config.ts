import { defineConfig } from 'vite'
import vueJsx from '@vitejs/plugin-vue-jsx'

export default defineConfig({
  plugins: [vueJsx()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/spring': { target:'http://127.0.0.1:18080', changeOrigin:true, rewrite:path=>path.replace(/^\/spring/,'') } },
  },
})
