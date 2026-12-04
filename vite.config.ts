import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base: './' → GitHub Pages 하위 경로(/repo-name/)에서도 그대로 동작
// viteSingleFile → JS/CSS를 index.html 한 파일에 인라인 (폰에서 파일 하나로 공유 가능)
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
});
