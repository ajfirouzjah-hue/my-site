import { createRoot } from 'react-dom/client';
import '@fontsource/vazirmatn/arabic-400.css';
import '@fontsource/vazirmatn/arabic-500.css';
import '@fontsource/vazirmatn/arabic-700.css';
import '@fontsource/vazirmatn/arabic-800.css';
import '@fontsource/vazirmatn/latin-500.css';
import '@fontsource/vazirmatn/latin-800.css';
import './styles/index.css';
import { App } from './App';

// Note: StrictMode is intentionally omitted — drei's <Html> portals use their
// own React roots and double-invoked effects in dev can race with unmounting.
createRoot(document.getElementById('root')!).render(<App />);
