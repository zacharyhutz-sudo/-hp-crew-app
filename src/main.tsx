import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import './interface.css';

const customer=/^\/home\/?$/.test(window.location.pathname);
const Root=customer?React.lazy(()=>import('./home/Home')):React.lazy(()=>import('./App'));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <React.Suspense fallback={<div className="container">Loading…</div>}><Root /></React.Suspense>
  </React.StrictMode>
);
