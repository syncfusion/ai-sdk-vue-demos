import { createApp } from 'vue';
import { registerLicense } from '@syncfusion/ej2-base';
import { license } from '@sample-browser/license';
import App from './App.vue';
import './browser/main.css';
import './browser/shell.css';
import { initTheme } from './browser/theme';

if (license) registerLicense(license);
initTheme();
createApp(App).mount('#root');
