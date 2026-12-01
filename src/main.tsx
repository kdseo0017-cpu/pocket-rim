import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './ui/styles.css';

const root = document.getElementById('root');
if (root === null) throw new Error('missing app root element');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
