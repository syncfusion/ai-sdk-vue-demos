/** Contextual follow-up prompts: chosen from the sample's capabilities and the latest answer, never a fixed list. */
export type SampleKind = 'generation' | 'structured' | 'fallback' | 'diagnostics';

const MAX = 4;

const topicOf = (text: string): string => {
  const heading =
    /^\s*#{1,3}\s+(.+)$/m.exec(text)?.[1] ?? /^\s*[-*\d.]*\s*\**([A-Z][^.\n:]{3,48})/m.exec(text)?.[1] ?? '';
  return heading.replace(/[*_`#]/g, '').trim();
};

const has = (text: string, re: RegExp): boolean => re.test(text);

export function suggestFor(kind: SampleKind, answer: string, prompt = ''): string[] {
  const topic = topicOf(answer) || topicOf(prompt);
  const about = topic ? ` about ${topic}` : '';
  const out: string[] = [];
  const list = has(answer, /^\s*(?:[-*]|\d+[.)])\s/m);
  const code = has(answer, /```/);
  switch (kind) {
    case 'generation':
      if (list) out.push('Turn this into a step-by-step plan', 'Convert this into a checklist');
      if (code) out.push('Explain this code line by line', 'Add error handling to this code');
      out.push(
        `Summarize this for an executive${about}`,
        'Rewrite this in three concise bullets',
        'Compare the main options in a table',
        'What are the risks or downsides?'
      );
      break;
    case 'structured':
      out.push(
        'Show missing required fields',
        'Generate the JSON schema for this record',
        'Validate the extracted properties',
        'Convert the result to CSV'
      );
      break;
    case 'fallback':
      out.push(
        'Continue the previous answer with more detail',
        'Summarize our conversation so far',
        'Explain why a fallback model might be used',
        'Give an example of a retry policy'
      );
      break;
    case 'diagnostics':
      out.push(
        'Explain two ways to reduce latency',
        'What do retries cost in tokens?',
        'Simulate a run blocked by policy',
        'Trace another live answer'
      );
      break;
  }
  return Array.from(new Set(out)).slice(0, MAX);
}
