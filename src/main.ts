import './style.css';
import { StudioShell } from './core/uiShell';
import { REGISTERED_KITS, STUDIO_CONFIG } from './kit';

const root = document.querySelector<HTMLElement>('#app');
if (!root) {
  throw new Error('Unable to mount 3D Asset Studio: #app container not found.');
}

new StudioShell(root, STUDIO_CONFIG, REGISTERED_KITS);
