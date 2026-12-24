import { render } from 'preact';
import './styles/base.css';
import { App } from './ui/App.tsx';
import { registerServiceWorker } from './ui/update.ts';

render(<App />, document.getElementById('app')!);
registerServiceWorker();
