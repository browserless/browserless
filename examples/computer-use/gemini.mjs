import { computerTurn, runExample } from './client.mjs';

const tool = 'computer_use';
await runExample(
  'GEMINI_API_KEY',
  'GEMINI_BASE_URL',
  'https://generativelanguage.googleapis.com',
  'gemini-helium',
  async ({ post, send, task, key }) => {
    let input = task;
    let previous_interaction_id;
    for (let turn = 0; turn < 20; turn++) {
      const response = await post(
        '/v1/interactions',
        {
          input,
          previous_interaction_id,
          tools: [{ type: tool, environment: 'browser' }],
        },
        { 'x-goog-api-key': key },
      );
      const calls = response.steps.filter(
        (block) => block.type === 'function_call',
      );
      if (!calls.length) {
        console.log(
          response.steps
            .filter((block) => block.type === 'model_output')
            .flatMap(({ content }) => content)
            .filter(({ type }) => type === 'text')
            .map(({ text }) => text)
            .join('\n'),
        );
        return;
      }
      input = await computerTurn(send, tool, calls);
      if (!input) return;
      previous_interaction_id = response.id;
    }
    console.error('Stopped after 20 turns.');
  },
);
