import { computerTurn, runExample } from './client.mjs';

const tool = 'computer_toolset_20260801';
await runExample(
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'https://api.anthropic.com',
  'claude-opus-5-6',
  async ({ post, send, task, key }) => {
    const messages = [{ role: 'user', content: task }];
    for (let turn = 0; turn < 20; turn++) {
      const { content } = await post(
        '/v1/messages',
        { messages, max_tokens: 4096, tools: [{ type: tool }] },
        {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
      );
      const calls = content.filter(
        (block) =>
          block.type === 'tool_use' && block.toolset_name === 'computer',
      );
      if (!calls.length) {
        console.log(
          content
            .filter((block) => block.type === 'text')
            .map(({ text }) => text)
            .join('\n'),
        );
        return;
      }
      const output = await computerTurn(send, tool, calls);
      if (!output) return;
      messages.push(
        { role: 'assistant', content },
        { role: 'user', content: output },
      );
    }
    console.error('Stopped after 20 turns.');
  },
);
