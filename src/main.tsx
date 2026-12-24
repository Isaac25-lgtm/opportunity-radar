import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './lib/auth';
import { MoneyProvider } from './lib/money';
import { ToastProvider } from './components/ui';
import './index.css';

// One route that holds the whole app: this kind of router can stop a page change when work is not saved.
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <AuthProvider>
        <MoneyProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </MoneyProvider>
      </AuthProvider>
    ),
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
