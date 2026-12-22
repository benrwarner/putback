import '@fontsource-variable/archivo/wdth.css';
import './styles/base.css';
import './styles/wall.css';
import './styles/views.css';
import './styles/sheet.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyLook } from './lib/theme';

applyLook();
createRoot(document.getElementById('root')!).render(<App />);
