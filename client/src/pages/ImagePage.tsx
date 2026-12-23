import { useState } from 'react';
import { DirectBillingNote } from '../components/DirectBillingNote';
import { ImageCanvas } from '../components/ImageCanvas';
import { ImageGenerationForm } from '../components/ImageGenerationForm';
import { PageIntro } from '../components/PageIntro';
import { useStudio } from '../context/StudioContext';
import { useImageGeneration } from '../hooks/useImageGeneration';

export function ImagePage({ onHelp }: { onHelp: () => void }) {
  const [prompt, setPrompt] = useState('');
  const { provider, notify } = useStudio();
  const generation = useImageGeneration();
  function useExample(value: string) {
    if (generation.busy) return;
    setPrompt(value);
    notify('A little inspiration, added to your prompt. Make it your own.');
    document.querySelector<HTMLTextAreaElement>('.prompt-group textarea')?.focus();
  }
  return <>
    <PageIntro eyebrow="THE IMAGE STUDIO" title="Big ideas start here." description="A few words. Your favorite model. An image that’s yours to keep." onHelp={onHelp} />
    <div className="creation-workspace image-workspace">
      <ImageGenerationForm key={provider} prompt={prompt} onPromptChange={setPrompt} busy={generation.busy} phase={generation.phase} error={generation.error} notice={generation.notice} onGenerate={generation.generate} onStop={generation.stop} />
      <ImageCanvas result={generation.result} busy={generation.busy} startedAt={generation.startedAt} onUsePrompt={useExample} onClear={generation.clearResult} />
    </div>
    <DirectBillingNote />
  </>;
}
