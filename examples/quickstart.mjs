// VoiceMint Node SDK quickstart.
//
// Run on your server (never in a browser or mobile app):
//
//   export VOICEMINT_API_KEY=vm_sk_test_...
//   # optional, to use the dev environment:
//   # export VOICEMINT_BASE_URL=https://api.example.test/api/v1  # optional override
//   npm run build && node examples/quickstart.mjs path/to/handbook.pdf
//
// Each step costs credits as in the web app (agent chat, TTS).

import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  APIError,
  InsufficientCreditsError,
  PermissionDeniedError,
  RateLimitError,
  VoiceMint,
} from '@voicemint/sdk';

async function main() {
  const client = new VoiceMint();

  const balance = await client.credits.balance();
  console.log(`Credits available: ${balance.total_available}`);

  // 1. A knowledge base with one uploaded file (or a text snippet).
  const kb = await client.knowledge.create('Quickstart docs', 'Created by the SDK example');
  const file = process.argv[2];
  const source = file
    ? await client.knowledge.uploadFile(kb.id, file)
    : await client.knowledge.addText(kb.id, 'FAQ', 'Refunds are accepted within 30 days.');
  console.log(`Source ${source.id} is ${source.status}`);

  // Ingestion runs in the background; wait until it is ready.
  let status = source.status;
  for (let i = 0; i < 30 && status === 'processing'; i++) {
    await sleep(2000);
    const { items } = await client.knowledge.sources(kb.id);
    status = items.find((s) => s.id === source.id)?.status ?? status;
  }
  console.log(`Source status: ${status}`);

  // 2. An agent that answers from that knowledge base.
  const agent = await client.agents.create({
    name: 'Quickstart support agent',
    instructions: 'Answer briefly using the knowledge base.',
    knowledge_base_ids: [kb.id],
    status: 'active',
  });
  const first = await client.agents.chat(agent.id, 'What is the refund policy?');
  console.log('Agent:', first.reply);
  const followUp = await client.agents.chat(agent.id, 'And after 30 days?', first.session_id);
  console.log('Agent:', followUp.reply);

  // 3. Speak the answer.
  const speech = await client.textToSpeech.create(followUp.reply, { voice: 'alloy', format: 'mp3' });
  await writeFile('reply.mp3', speech.audio);
  console.log(`Wrote reply.mp3 (${speech.audio.byteLength} bytes)`);

  // Clean up.
  await client.agents.delete(agent.id);
  await client.knowledge.delete(kb.id);
}

main().catch((err) => {
  if (err instanceof InsufficientCreditsError) console.error(`Not enough credits: ${err.message}`);
  else if (err instanceof PermissionDeniedError) console.error(`This key may not do that: ${err.message}`);
  else if (err instanceof RateLimitError) console.error(`Rate limited; retry in ${err.retryAfter}s`);
  else if (err instanceof APIError) console.error(`VoiceMint API error ${err.status}: ${err.message}`);
  else console.error(err);
  process.exitCode = 1;
});
