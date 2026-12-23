import { computerTurn, runExample } from './client.mjs';

const tool = 'computer';
await runExample(
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'https://api.openai.com',
  'gpt-6.2-sol',
  async ({ post, send, task, key }) => {
    let input = task;
    let previous_response_id;
    for (let turn = 0; turn < 20; turn++) {
      const response = await post(
        '/v1/responses',
        { input, previous_response_id, tools: [{ type: tool }] },
        {
          Authorization: `Bearer ${key}`,
        },
      );
      const calls = response.output.filter(
        (block) => block.type === 'computer_call',
      );
      if (!calls.length) {
        console.log(
          response.output
            .filter((block) => block.type === 'message')
            .flatMap(({ content }) => content)
            .filter(({ type }) => type === 'output_text')
            .map(({ text }) => text)
            .join('\n'),
        );
        return;
      }
      input = await computerTurn(send, tool, calls);
      if (!input) return;
      previous_response_id = response.id;
    }
    console.error('Stopped after 20 turns.');
  },
);
