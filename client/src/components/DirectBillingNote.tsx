import { ArrowUpRight, KeyRound } from 'lucide-react';

export function DirectBillingNote() {
  return (
    <aside className="direct-billing-note">
      <span className="direct-note-icon"><KeyRound size={21} strokeWidth={1.6} /></span>
      <div><strong>Creativity without the credit system.</strong><p>Bring your API key. Pay your provider directly. We keep it that simple.</p></div>
      <a className="text-button" href="#settings">Set up your key <ArrowUpRight size={15} /></a>
    </aside>
  );
}
