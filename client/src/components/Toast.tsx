import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export function Toast() {
  const { toast, dismissToast } = useStudio();
  if (!toast) return null;
  const Icon = toast.tone === 'success' ? CheckCircle2 : toast.tone === 'error' ? TriangleAlert : Info;

  return (
    <div className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} aria-label="Studio notification">
      <Icon size={21} className="toast-icon" />
      <p>{toast.message}</p>
      <button type="button" className="icon-button" aria-label="Dismiss notification" onClick={dismissToast}><X size={17} /></button>
    </div>
  );
}
