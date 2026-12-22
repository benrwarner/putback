import '@fontsource-variable/archivo/wdth.css';
import './styles/base.css';
import './styles/wall.css';
import './styles/views.css';
import './styles/sheet.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme } from './lib/theme';

applyTheme();
createRoot(document.getElementById('root')!).render(<App />);
