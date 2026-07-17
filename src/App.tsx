/**
 * App.tsx — Shell: top bar, view router, global drawers.
 */
import LibraryView from './components/LibraryView';
import MidiLearnPanel from './components/MidiLearnPanel';
import PlayView from './components/PlayView';
import ResultsScreen from './components/ResultsScreen';
import SettingsPanel from './components/SettingsPanel';
import TopBar from './components/TopBar';
import { useAppStore } from './store/useAppStore';

export default function App() {
  const view = useAppStore((s) => s.view);
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar />
      {view === 'library' && <LibraryView />}
      {view === 'play' && <PlayView />}
      {view === 'results' && <ResultsScreen />}
      <SettingsPanel />
      <MidiLearnPanel />
    </div>
  );
}
