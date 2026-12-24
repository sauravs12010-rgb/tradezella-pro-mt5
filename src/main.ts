import { mountApp } from './App';

function boot() {
  const root = document.getElementById('root');
  if (!root) {
    throw new Error('Root mount element #root was not found in index.html');
  }
  mountApp(root);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
