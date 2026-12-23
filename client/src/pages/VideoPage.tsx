import { useEffect, useState } from 'react';
import { isVideoProvider } from '../../../shared/video-models';
import { DirectBillingNote } from '../components/DirectBillingNote';
import { PageIntro } from '../components/PageIntro';
import { VideoCanvas } from '../components/VideoCanvas';
import { VideoGenerationForm } from '../components/VideoGenerationForm';
import { useStudio } from '../context/StudioContext';
import { useVideoGeneration } from '../hooks/useVideoGeneration';

export function VideoPage({ onHelp }: { onHelp: () => void }) {
  const { provider: selected, setProvider, notify } = useStudio();
  const provider = isVideoProvider(selected) ? selected : 'fal';
  const [prompt, setPrompt] = useState('');
  const generation = useVideoGeneration(provider);
  // Pick a real video provider, without deleting or modifying any Cloudflare credentials.
  useEffect(() => { if (!isVideoProvider(selected)) setProvider('fal'); }, [selected, setProvider]);
  function useExample(value: string) {
    if (generation.busy) return;
    setPrompt(value); notify('A little inspiration, added to your scene. Make it your own.');
    document.querySelector<HTMLTextAreaElement>('.video-generation-form textarea')?.focus();
  }
  return <>
    <PageIntro eyebrow="THE VIDEO STUDIO" title="Let your ideas move." description="A few words. An optional first frame. A scene worth watching." onHelp={onHelp} />
    <div className="creation-workspace video-workspace"><VideoGenerationForm key={provider} provider={provider} onProviderChange={setProvider} prompt={prompt} onPromptChange={setPrompt} busy={generation.busy} unresolved={generation.unresolved} phase={generation.phase} error={generation.error} errorProvider={generation.errorProvider} notice={generation.notice} onGenerate={generation.generate} onPause={generation.pause} /><VideoCanvas phase={generation.phase} job={generation.job} result={generation.result} busy={generation.busy} unresolved={generation.unresolved} startedAt={generation.startedAt} onUsePrompt={useExample} onResume={generation.resume} onForget={generation.forgetJob} onClear={generation.clearResult} /></div>
    <DirectBillingNote />
  </>;
}
