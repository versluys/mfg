// Entry point. Owned by the UI agent.
import './ui/styles.css';
import { mount } from './ui/app';
import { createSource, seedFromSearch } from './ui/source';

const app = document.getElementById('app');
if (app) mount(app, createSource(seedFromSearch(window.location.search)));
