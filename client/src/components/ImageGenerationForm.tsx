import { GenerationCostNotice } from './GenerationCostNotice';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ArrowUpRight, ChevronDown, Info, KeyRound, LoaderCircle, RotateCcw, ShieldCheck, Sparkles, TriangleAlert, WandSparkles, X } from 'lucide-react';
import { imageErrors, type ImageGenerationError } from '../../../shared/image-errors';
import { imageRatios, modelsForProvider, type ImageRatio } from '../../../shared/image-models';
import { useStudio } from '../context/StudioContext';
import { inspirationPrompts, providers } from '../lib/providers';
import { providerIds } from '../providers/types';

const billingUrls = {
  fal: 'https://fal.ai/dashboard/billing',
  replicate: 'https://replicate.com/account/billing',
  cloudflare: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai',
};

export function ImageGenerationForm({ prompt, onPromptChange, busy, phase, error, notice, onGenerate, onStop }: {
  prompt: string; onPromptChange: (prompt: string) => void; busy: boolean; phase: string;
  error: ImageGenerationError | null; notice: string;
  onGenerate: (input: { model: string; prompt: string; aspectRatio: ImageRatio }) => Promise<void>; onStop: () => void;
}) {
  const { provider, setProvider, savedProviders, vaultState, notify } = useStudio();
  const models = modelsForProvider(provider);
  const [modelId, setModelId] = useState(models[0]?.id ?? '');
  const [ratioValue, setRatioValue] = useState<ImageRatio>('1:1');
  const model = models.find((entry) => entry.id === modelId) ?? models[0];
  const ratio = model.ratios.includes(ratioValue) ? ratioValue : model.ratios[0];
  const ratios = imageRatios.filter((entry) => model.ratios.includes(entry.value));
  const id = useId();
  const idea = useRef(0);
  const detail = error ? imageErrors[error.code] : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prompt.trim()) document.getElementById(`${id}-prompt`)?.focus();
    void onGenerate({ model: model.id, prompt, aspectRatio: ratio });
  }
  function reset() {
    onPromptChange(''); setModelId(models[0].id); setRatioValue('1:1');
    notify('A fresh canvas. Your last image stays available to download.');
  }

  return (
    <form method="post" className="studio-card generation-form image-generation-form" onSubmit={submit} noValidate>
      <div className="card-heading"><div><h2>Describe your idea</h2><p>A little detail goes a long way.</p></div><button type="button" className="icon-button reset-button" onClick={reset} disabled={busy} aria-label="Reset image settings" title="Start fresh"><RotateCcw size={17} /></button></div>
      <div className="form-content">
        <div className="field-group image-provider-field"><div className="field-label-row"><label htmlFor={`${id}-provider`}>Provider</label><span className="field-hint"><ShieldCheck size={11} />Your key. Your account.</span></div>
          <div className="field-select-wrap"><select id={`${id}-provider`} value={provider} onChange={(event) => setProvider(event.target.value as typeof provider)} disabled={vaultState === 'loading'}>{providerIds.map((entry) => <option key={entry} value={entry}>{providers[entry].name}</option>)}</select><ChevronDown size={15} /></div>
          {vaultState === 'loading' ? <p className="image-key-hint">Opening device settings…</p> : savedProviders.includes(provider) ? <p className="image-key-hint"><KeyRound size={12} />Using the key saved only in this browser.<a href="#settings">Manage<ArrowUpRight size={11} /></a></p> : <p className="image-key-hint missing"><KeyRound size={12} />No saved connection.<a href="#settings">Add in Settings<ArrowUpRight size={11} /></a></p>}
        </div>
        <fieldset className="image-inputs" disabled={busy}>
          <div className="field-group"><div className="field-label-row"><label htmlFor={`${id}-model`}>Model</label><a href={model.docsUrl} target="_blank" rel="noopener noreferrer" className="model-docs-link">Model details<ArrowUpRight size={11} /></a></div>
            <div className="model-select-wrap"><span className={`provider-mark provider-${provider}`} aria-hidden="true">{providers[provider].mark}</span><select id={`${id}-model`} value={model.id} onChange={(event) => { setModelId(event.target.value); const next = models.find((entry) => entry.id === event.target.value)!; if (!next.ratios.includes(ratioValue)) setRatioValue(next.ratios[0]); }}>{models.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select><ChevronDown size={16} className="select-chevron" /></div>
            <p className="model-description">{model.description}</p>
          </div>
          <div className="field-group prompt-group"><div className="field-label-row"><label htmlFor={`${id}-prompt`}>Your prompt</label><button type="button" className="prompt-ideas" onClick={() => { onPromptChange(inspirationPrompts[idea.current % inspirationPrompts.length]); idea.current += 1; }}><WandSparkles size={13} />Prompt ideas</button></div>
            <div className="textarea-wrap"><textarea id={`${id}-prompt`} value={prompt} onChange={(event) => onPromptChange(event.target.value)} maxLength={2000} rows={6} placeholder="A liquid chrome sculpture floating above sun-kissed dunes, dreamy pastel skies, soft morning light…" aria-describedby={`${id}-prompt-help`} /><div className="textarea-footer" id={`${id}-prompt-help`}><span>Let your imagination do the talking.</span><span>{prompt.length.toLocaleString()} / 2,000</span></div></div>
          </div>
          <fieldset className="field-group aspect-fieldset"><legend>Aspect ratio</legend><div className={`aspect-options${ratios.length === 1 ? ' single-ratio' : ''}`}>{ratios.map((entry) => <label key={entry.value} className={`aspect-option${ratio === entry.value ? ' selected' : ''}`}><input type="radio" name={`${id}-ratio`} value={entry.value} checked={ratio === entry.value} onChange={() => setRatioValue(entry.value)} /><span className={`aspect-shape ${entry.shape}`} aria-hidden="true" /><span className="aspect-value">{entry.value}</span><span className="aspect-name">{entry.label}</span></label>)}</div>
            {model.sizing === 'fixed' && <p className="ratio-note"><Info size={13} />This model has square output only. Choose Lucid Origin for portrait or landscape.</p>}
          </fieldset>
        </fieldset>
        <div className="image-run-summary"><span><Sparkles size={13} />One image per generation</span><span>No automatic retries</span></div>
        {detail && <div className="image-generation-error" role="alert" aria-label="Image generation error"><TriangleAlert size={19} /><div><strong>{detail.title}</strong><p>{detail.message}</p>{error?.retryAfter && <p>Wait at least {error.retryAfter} seconds before trying again.</p>}{detail.action === 'settings' && <a href="#settings">Open Settings<ArrowUpRight size={13} /></a>}{detail.action === 'billing' && <a href={billingUrls[provider]} target="_blank" rel="noopener noreferrer">Open provider dashboard<ArrowUpRight size={13} /></a>}</div></div>}
        {notice && <p className="image-generation-notice" role="status" aria-label="Image generation status"><Info size={15} />{notice}</p>}
        <GenerationCostNotice provider={provider} kind="image" id={`${id}-generation-cost`} />
        <div className="generate-action"><button className="button button-primary generate-button" type="submit" aria-describedby={`${id}-generation-cost`} disabled={busy || vaultState === 'loading'}>{busy ? <LoaderCircle size={18} className="spinning" /> : <Sparkles size={18} />}<span>{busy ? phase === 'opening' ? 'Opening saved connection…' : 'Generating your image…' : 'Generate image'}</span>{!busy && <ArrowRight size={18} />}</button>
          {busy && <button type="button" className="button button-secondary stop-generation" onClick={onStop}><X size={15} />Stop waiting</button>}
          <p className="image-billing-disclaimer"><Info size={13} />Generate sends your prompt and saved credentials through the proxy to {providers[provider].name}. Your provider’s charges and content policies apply.</p>
        </div>
      </div>
    </form>
  );
}
