import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root:'src',
  plugins:[react()],
  server:{fs:{deny:['.env*','**/.data/**','**/.upstox_token','**/server/**','**/.git/**','*.{crt,pem}']}},
  build:{outDir:'../dist',emptyOutDir:true}
})
