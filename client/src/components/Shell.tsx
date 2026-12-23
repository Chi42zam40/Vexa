import { ArrowUpRight, Check, ChevronRight, CircleHelp, Grid2X2, Image as ImageIcon, KeyRound, Monitor, Settings2, Video } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStudio } from '../context/StudioContext';
import { useProxyStatus } from '../hooks/useProxyStatus';
import type { Page } from '../lib/providers';
import { Brand } from './Brand';

const navigation = [
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'video', label: 'Video', icon: Video },
  { id: 'gallery', label: 'Gallery', icon: Grid2X2 },
  { id: 'settings', label: 'Settings', icon: Settings2 },
] as const;
const pageLabels: Record<Page, string> = { image: 'Image studio', video: 'Video studio', gallery: 'Gallery', settings: 'Settings' };

export function Shell({ page, onHelp, children }: { page: Page; onHelp: () => void; children: ReactNode }) {
  const { provider, savedProviders } = useStudio();
  const hasSavedKey = savedProviders.includes(provider);
  const proxy = useProxyStatus();

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault();
        document.getElementById('main-content')?.focus();
      }}>Skip to content</a>
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">YOUR WORKSPACE</div>
        <nav className="desktop-nav" aria-label="Main navigation">
          {navigation.map(({ id, label, icon: Icon }) => (
            <a key={id} href={`#${id}`} className={`nav-link${id === 'settings' ? ' settings-link' : ''}`} aria-current={page === id ? 'page' : undefined}>
              <Icon size={20} strokeWidth={1.7} />
              <span>{label}</span>
              {page === id && <span className="nav-indicator" />}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="byok-card">
            <span className="byok-icon"><KeyRound size={19} strokeWidth={1.7} /></span>
            <span className="tiny-star" aria-hidden="true">✳</span>
            <h3>Your key.<br />Your possibilities.</h3>
            <p>No credits. No subscriptions.<br />Just you and your imagination.</p>
            <a href="#settings">Make it yours <ArrowUpRight size={16} /></a>
          </div>
          <div className="local-workspace">
            <span className="workspace-avatar"><Monitor size={18} /></span>
            <div><strong>Personal workspace</strong><span>No account needed</span></div>
            <span className="local-dot" title="Local workspace" />
          </div>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="desktop-breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{pageLabels[page]}</strong><span className="preview-pill">{page === 'settings' ? 'Device settings' : page === 'image' ? 'Image studio' : page === 'video' ? 'Video studio' : 'Device Gallery'}</span></div>
          <div className="mobile-brand"><Brand compact /></div>
          <div className="topbar-actions">
            <a className={`key-status${hasSavedKey ? ' key-saved' : ''}`} href="#settings" title={hasSavedKey ? 'Saved only in this browser. This does not mean the key has been verified.' : 'Add your own provider API key in Settings'}>
              {hasSavedKey ? <Check size={15} /> : <KeyRound size={15} />}
              <span>{hasSavedKey ? 'Key saved locally' : 'Add API key'}</span>
              {!hasSavedKey && <ArrowUpRight size={13} className="key-arrow" />}
            </a>
            <span className="topbar-divider" />
            <button type="button" className="icon-button help-button" aria-label="How Vexa works" onClick={onHelp}><CircleHelp size={20} strokeWidth={1.7} /></button>
          </div>
        </header>

        <main id="main-content" className="page-content" tabIndex={-1}>{children}</main>
        <footer className="app-footer">
          <span>A little less friction. A little more imagination.</span>
          <span className="proxy-status" title={proxy === 'offline' ? 'Run npm run dev to start both services.' : 'Image and video generation are connected. Your provider bills you directly.'}>
            <span className={`status-dot status-${proxy}`} />
            {proxy === 'checking' ? 'Checking proxy' : proxy === 'ready' ? 'Proxy ready' : 'Proxy offline'}
            <span className="footer-separator">·</span> BYOK · your provider, directly
          </span>
        </footer>
      </div>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {navigation.map(({ id, label, icon: Icon }) => (
          <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
            <Icon size={21} strokeWidth={1.8} /><span>{label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
