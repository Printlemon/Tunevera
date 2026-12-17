import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initGlass } from './glass';
import { initNative } from './native';
import './styles.css';

initGlass();
initNative();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
