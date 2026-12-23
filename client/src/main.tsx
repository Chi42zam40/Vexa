import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import { StudioProvider } from './context/StudioContext';
import { GalleryProvider } from './context/GalleryContext';
import App from './App';
import './styles.css';
import './styles.mobile.css';
import './styles.settings.css';
import './styles.image.css';
import './styles.video.css';
import './styles.gallery.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StudioProvider><GalleryProvider><App /></GalleryProvider></StudioProvider>
  </React.StrictMode>,
);
