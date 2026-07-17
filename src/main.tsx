import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { midiService } from './services/MidiService';
import { useAppStore } from './store/useAppStore';

// Kick off async init (library from IndexedDB, MIDI access, keyboard fallback).
void useAppStore.getState().init();
void midiService.init();
midiService.setKeyboardEnabled(useAppStore.getState().settings.keyboardFallback);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
