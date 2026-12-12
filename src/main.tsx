import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource/bagel-fat-one/latin-ext-400.css';
import '@fontsource-variable/overpass/wght.css';
import '@fontsource/overpass-mono/latin-400.css';
import '@fontsource/overpass-mono/latin-ext-400.css';
import '@fontsource/overpass-mono/latin-600.css';
import '@fontsource/overpass-mono/latin-ext-600.css';
import '@fontsource/overpass-mono/latin-700.css';
import '@fontsource/overpass-mono/latin-ext-700.css';
import App from '@/App';
import '@/index.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
