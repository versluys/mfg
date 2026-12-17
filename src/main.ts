// Entry point. Owned by the UI agent.
import './ui/styles.css';
import { mount } from './ui/app';

const app = document.getElementById('app');
if (app) mount(app);
