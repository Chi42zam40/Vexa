import { ArrowUpRight, TriangleAlert } from 'lucide-react';
import { providers } from '../lib/providers';
import type { ProviderId } from '../providers/types';

/** Static official links only: never put a user's token or Account ID in an external URL. */
export function GenerationCostNotice({ provider, kind, id }: { provider: ProviderId; kind: 'image' | 'video'; id: string }) {
  const info = providers[provider];
  return <aside className="generation-cost-notice" aria-label="Generation cost notice" id={id}>
    <TriangleAlert size={17} />
    <div><strong>Generating {kind === 'video' ? 'video' : 'images'} may cost money.</strong>
      <p>{info.name} bills your provider account directly. Prices depend on the model{kind === 'video' ? ', duration, and output options' : ' and output options'}. Check current rates and your balance before generating. Stopping, pausing, or a timeout does not guarantee cancellation or prevent charges.</p>
      <div className="generation-provider-links"><a href={info.connection.keysUrl} target="_blank" rel="noopener noreferrer">Get a {info.name} key<ArrowUpRight size={12} /></a><a href={info.connection.pricingUrl} target="_blank" rel="noopener noreferrer">{info.name} pricing<ArrowUpRight size={12} /></a></div>
      <p className="generation-cost-footnote">No Vexa credits, payments, or subscriptions. Provider charges are separate from any cost to host this app.</p>
    </div>
  </aside>;
}
