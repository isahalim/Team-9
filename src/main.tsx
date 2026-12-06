import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import Root from './App';
import { useStore } from './store/store';

// In development the store is reachable from the console, for inspection.
if (import.meta.env.DEV) (window as unknown as { tend: typeof useStore }).tend = useStore;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
