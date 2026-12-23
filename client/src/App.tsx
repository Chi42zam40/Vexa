import { useState } from 'react';
import { ArrowRight, KeyRound, Palette, Sparkles } from 'lucide-react';
import { Dialog } from './components/Dialog';
import { Shell } from './components/Shell';
import { Toast } from './components/Toast';
import { usePage } from './hooks/usePage';
import { GalleryPage } from './pages/GalleryPage';
import { ImagePage } from './pages/ImagePage';
import { SettingsPage } from './pages/SettingsPage';
import { VideoPage } from './pages/VideoPage';

export default function App() {
  const page = usePage();
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <>
      <Shell page={page} onHelp={() => setHelpOpen(true)}>
        {page === 'image' && <ImagePage onHelp={() => setHelpOpen(true)} />}
        {page === 'video' && <VideoPage onHelp={() => setHelpOpen(true)} />}
        {page === 'gallery' && <GalleryPage />}
        {page === 'settings' && <SettingsPage />}
      </Shell>
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Less friction. More imagination.">
        <p className="help-intro">Meet Vexa: your personal, bring-your-own-key studio for AI images and video. No credits, payments, or subscriptions in the app.</p>
        <div className="help-steps"><div><KeyRound size={21} /><span><strong>Your key.</strong><p>Choose fal.ai, Replicate, or Cloudflare Workers AI in Settings. Keys and account details are encrypted in this browser, not saved on the backend.</p></span></div><div><Sparkles size={21} /><span><strong>Your idea.</strong><p>Describe an image or video, choose a supported model, then generate. Add an optional first frame for video. Completed files save to this device’s Gallery. Download important files as backups.</p></span></div><div><Palette size={21} /><span><strong>Your provider.</strong><p>Image and video generation use your saved provider connection only after you click Generate. Video status checks track the same provider job. Your provider handles the request and bills you directly. No automatic retries.</p></span></div></div>
        <div className="scaffold-notice"><span><strong>Private connections. Deliberate generation.</strong><p>Credentials are stored only in this browser and used transiently by the backend for explicit tests or generation, without backend saving or logging. Completed image/video files and prompts save only in this browser’s Gallery, not on the backend. Gallery media is not encrypted or synced; browser storage cleanup can remove it. Video jobs and starting frames remain page-memory only until an output is retrieved. Pausing checks does not cancel provider work or charges.</p></span></div>
        <button type="button" className="button button-primary help-close" onClick={() => setHelpOpen(false)}>Room for your next big idea<ArrowRight size={17} /></button>
      </Dialog>
      <Toast />
    </>
  );
}
