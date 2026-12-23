import { ArrowUpRight } from 'lucide-react';

export function PageIntro({ eyebrow, title, description, onHelp }: {
  eyebrow: string;
  title: string;
  description: string;
  onHelp?: () => void;
}) {
  return (
    <div className="page-intro">
      <div>
        <p className="eyebrow"><span />{eyebrow}</p>
        <h1>{title}</h1>
        <p className="page-description">{description}</p>
      </div>
      {onHelp && <button type="button" className="text-button intro-help" onClick={onHelp}>A quick tour <ArrowUpRight size={15} /></button>}
    </div>
  );
}
